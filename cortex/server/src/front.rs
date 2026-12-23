//! The connections a service takes, and how much of it one client may hold.
//!
//! **A limit counts people where it can, and addresses where it must.** A
//! request that carries a token the service signed counts against its account,
//! whatever address it comes from: a web app asks for everyone who uses it from
//! a few addresses of its own, and an office shares one. Every other request
//! counts against the address it comes from, since that is all it shows.
//!
//! **Behind a proxy, every connection comes from the proxy.** Name the header
//! the proxy writes the client's address in with [`Front::behind`]. Without
//! one, a private address is taken for a proxy and is not limited here, so
//! [`CONNECTIONS`] alone holds what comes through it.

use std::{
    collections::HashMap,
    future::Future,
    io,
    net::IpAddr,
    pin::Pin,
    sync::{Arc, Mutex, PoisonError},
    task::{Context, Poll},
    time::Duration,
};

use http_body_util::BodyExt as _;
use hyper::{
    body::{Bytes, Frame, Incoming, SizeHint},
    header::{HeaderMap, HeaderName, HeaderValue, CONNECTION},
    Request, Response,
};
use hyper_util::rt::{TokioIo, TokioTimer};
use tokio::{
    io::{AsyncRead, AsyncWrite, ReadBuf},
    net::TcpListener,
    time::Sleep,
};

use crate::{
    http::{refused, Body, Server, CONNECTIONS, HEADERS_WITHIN},
    Refusal,
};

/// The most requests one client has under way at once: an account, or an
/// address with no token. An open change stream is one of them, and an answer
/// is under way until the service has handed over all of it.
pub const REQUESTS_EACH: usize = 64;

/// The most connections one public address holds open at once, where the
/// service has no proxy in front that names its clients: a quarter of
/// [`CONNECTIONS`], so an office that shares an address fits, and one address
/// never holds the service.
pub const CONNECTIONS_EACH: usize = 250;

/// The most requests with no token of the service's under way at once, from
/// every address together: a person with many addresses still leaves a
/// quarter of [`CONNECTIONS`] to the people signed in.
pub const REQUESTS_UNKNOWN: usize = 750;

/// How long the service waits for a client to take more of an answer before
/// it closes the connection. Long, since a system says a connection has room
/// only once a good part of its buffer is free, so a slow link that reads all
/// the while can look still for a minute. A client that has gone leaves a
/// change stream's few bytes in that buffer, and is found by the connection's
/// own timeout or the end of its token.
pub const TAKEN_WITHIN: Duration = Duration::from_secs(120);

/// The most of an answer handed over at once, and the most that waits to be
/// written. One handed over whole would give its client's place back before
/// the client had read any of it.
const PIECE: usize = 64 * 1024;

/// How long [`Front::serve`] waits after a connection could not be accepted,
/// as when the process has no files left to open.
const ACCEPT_AGAIN: Duration = Duration::from_millis(100);

/// Who a request counts against.
#[derive(Clone, Debug, Eq, Hash, PartialEq)]
enum Client {
    /// The account a token of the service's names.
    Account(String),
    /// An IPv4 address, or the /64 an IPv6 one is in: one customer of a
    /// network is given at least that many, and could ask from each.
    Address(IpAddr),
    /// Every address together.
    Unknown,
}

/// `address` as it is counted.
fn counted(address: IpAddr) -> Client {
    Client::Address(match address.to_canonical() {
        IpAddr::V6(v6) => {
            let [a, b, c, d, ..] = v6.segments();
            IpAddr::from([a, b, c, d, 0, 0, 0, 0])
        }
        v4 @ IpAddr::V4(_) => v4,
    })
}

/// Whether `address` is on a network of its own, such as this machine, a
/// provider's private network, or an office's.
fn private(address: IpAddr) -> bool {
    match address.to_canonical() {
        IpAddr::V4(v4) => {
            let [a, b, ..] = v4.octets();
            v4.is_loopback()
                || v4.is_private()
                || v4.is_link_local()
                || v4.is_unspecified()
                // 100.64.0.0/10, which providers number their own networks in.
                || (a == 100 && (64..128).contains(&b))
        }
        IpAddr::V6(v6) => {
            let first = v6.segments()[0];
            v6.is_loopback()
                || v6.is_unspecified()
                // fc00::/7, private, and fe80::/10, one link's.
                || first & 0xfe00 == 0xfc00
                || first & 0xffc0 == 0xfe80
        }
    }
}

/// How many places each client holds, of requests or of connections.
type Held = Arc<Mutex<HashMap<Client, usize>>>;

/// One place a client holds, given back when it is dropped.
struct Place {
    held: Held,
    client: Client,
}

impl Place {
    /// A place for `client`, or none where it holds `most`.
    fn take(held: &Held, client: Client, most: usize) -> Option<Self> {
        let mut counts = held.lock().unwrap_or_else(PoisonError::into_inner);
        let count = counts.entry(client.clone()).or_default();
        if *count >= most {
            return None;
        }
        *count += 1;
        drop(counts);
        Some(Self {
            held: Arc::clone(held),
            client,
        })
    }
}

/// What one request holds: its client's place, and for an address one of
/// those every address shares.
type Places = (Place, Option<Place>);

impl Drop for Place {
    fn drop(&mut self) {
        let mut counts = self.held.lock().unwrap_or_else(PoisonError::into_inner);
        if let Some(count) = counts.get_mut(&self.client) {
            *count -= 1;
            if *count == 0 {
                counts.remove(&self.client);
            }
        }
    }
}

/// An answer's body, which holds its client's place until the last of it is
/// handed over or the connection ends.
struct Holding {
    body: Body,
    /// What is left of the data last taken from `body`.
    left: Bytes,
    _places: Places,
}

impl hyper::body::Body for Holding {
    type Data = Bytes;
    type Error = std::convert::Infallible;

    fn poll_frame(
        mut self: Pin<&mut Self>,
        context: &mut Context<'_>,
    ) -> Poll<Option<Result<Frame<Bytes>, Self::Error>>> {
        if self.left.is_empty() {
            match Pin::new(&mut self.body).poll_frame(context) {
                Poll::Ready(Some(Ok(frame))) => match frame.into_data() {
                    Ok(data) => self.left = data,
                    Err(other) => return Poll::Ready(Some(Ok(other))),
                },
                other => return other,
            }
        }
        let most = self.left.len().min(PIECE);
        // A copy, since a slice would keep the whole answer in memory after
        // the place is given back, until its last piece is written.
        let piece = Bytes::copy_from_slice(&self.left.split_to(most));
        Poll::Ready(Some(Ok(Frame::data(piece))))
    }

    fn is_end_stream(&self) -> bool {
        self.left.is_empty() && self.body.is_end_stream()
    }

    fn size_hint(&self) -> SizeHint {
        let left = self.left.len() as u64;
        let rest = self.body.size_hint();
        let mut hint = SizeHint::new();
        hint.set_lower(rest.lower() + left);
        if let Some(upper) = rest.upper() {
            hint.set_upper(upper + left);
        }
        hint
    }
}

/// A connection that ends where its client takes nothing for `within` while
/// the service has more to send.
struct Taken<S> {
    stream: S,
    within: Duration,
    /// Running from the first write the client left no room for.
    waiting: Option<Pin<Box<Sleep>>>,
}

impl<S> Taken<S> {
    fn new(stream: S, within: Duration) -> Self {
        Self {
            stream,
            within,
            waiting: None,
        }
    }

    /// `wrote` as it is, or the error that ends the connection where writes
    /// have found no room for `within`.
    fn timed(
        &mut self,
        context: &mut Context<'_>,
        wrote: Poll<io::Result<usize>>,
    ) -> Poll<io::Result<usize>> {
        if wrote.is_ready() {
            self.waiting = None;
            return wrote;
        }
        let within = self.within;
        let waiting = self
            .waiting
            .get_or_insert_with(|| Box::pin(tokio::time::sleep(within)));
        match waiting.as_mut().poll(context) {
            Poll::Ready(()) => Poll::Ready(Err(io::ErrorKind::TimedOut.into())),
            Poll::Pending => Poll::Pending,
        }
    }
}

impl<S: AsyncRead + Unpin> AsyncRead for Taken<S> {
    fn poll_read(
        mut self: Pin<&mut Self>,
        context: &mut Context<'_>,
        into: &mut ReadBuf<'_>,
    ) -> Poll<io::Result<()>> {
        Pin::new(&mut self.stream).poll_read(context, into)
    }
}

impl<S: AsyncWrite + Unpin> AsyncWrite for Taken<S> {
    fn poll_write(
        mut self: Pin<&mut Self>,
        context: &mut Context<'_>,
        bytes: &[u8],
    ) -> Poll<io::Result<usize>> {
        let wrote = Pin::new(&mut self.stream).poll_write(context, bytes);
        self.timed(context, wrote)
    }

    fn poll_write_vectored(
        mut self: Pin<&mut Self>,
        context: &mut Context<'_>,
        bytes: &[io::IoSlice<'_>],
    ) -> Poll<io::Result<usize>> {
        let wrote = Pin::new(&mut self.stream).poll_write_vectored(context, bytes);
        self.timed(context, wrote)
    }

    fn is_write_vectored(&self) -> bool {
        self.stream.is_write_vectored()
    }

    fn poll_flush(mut self: Pin<&mut Self>, context: &mut Context<'_>) -> Poll<io::Result<()>> {
        Pin::new(&mut self.stream).poll_flush(context)
    }

    fn poll_shutdown(mut self: Pin<&mut Self>, context: &mut Context<'_>) -> Poll<io::Result<()>> {
        Pin::new(&mut self.stream).poll_shutdown(context)
    }
}

/// The loop that takes connections for a [`Server`], and holds each client to
/// its share of them. [`crate::serve`] is this with every default; a host
/// that answers routes of its own, or that a proxy stands in front of, makes
/// one.
#[derive(Clone)]
pub struct Front {
    server: Arc<Server>,
    behind: Option<HeaderName>,
    connections: usize,
    connections_each: usize,
    requests_each: usize,
    requests_unknown: usize,
    headers_within: Duration,
    taken_within: Duration,
    not_accepted: Option<NotAccepted>,
    requests: Held,
    addresses: Held,
}

/// What a host does about a connection that could not be accepted.
type NotAccepted = Arc<dyn Fn(&io::Error) + Send + Sync>;

impl Front {
    /// The loop in front of `server`, with no proxy before it.
    #[must_use]
    pub fn new(server: Arc<Server>) -> Self {
        Self {
            server,
            behind: None,
            connections: CONNECTIONS,
            connections_each: CONNECTIONS_EACH,
            requests_each: REQUESTS_EACH,
            requests_unknown: REQUESTS_UNKNOWN,
            headers_within: HEADERS_WITHIN,
            taken_within: TAKEN_WITHIN,
            not_accepted: None,
            requests: Held::default(),
            addresses: Held::default(),
        }
    }

    /// The same, behind a proxy that writes the client's address in `header`,
    /// such as Fly's `fly-client-ip`.
    ///
    /// **Name only a header the proxy writes itself, over any the client
    /// sent**, and that holds one address. A client that could write it would
    /// choose what it is counted as.
    #[must_use]
    pub fn behind(mut self, header: HeaderName) -> Self {
        self.behind = Some(header);
        self
    }

    /// The same, closing a connection that does not send a request's headers
    /// within `within`, in place of [`HEADERS_WITHIN`].
    #[must_use]
    pub fn headers_within(mut self, within: Duration) -> Self {
        self.headers_within = within;
        self
    }

    /// The same, calling `tell` with the error each time a connection could
    /// not be accepted, in place of a line on the service's own log: a host
    /// with logs or alerts of its own reports it there. It runs in the loop
    /// that takes connections, and as often as [`Front::serve`] tries again,
    /// so it returns at once.
    #[must_use]
    pub fn not_accepted(mut self, tell: impl Fn(&io::Error) + Send + Sync + 'static) -> Self {
        self.not_accepted = Some(Arc::new(tell));
        self
    }

    /// The same, holding `connections` open at once, for a test.
    #[cfg(test)]
    pub(crate) fn at_most(mut self, connections: usize) -> Self {
        self.connections = connections;
        self
    }

    /// Who a request with `headers`, on a connection from `peer`, counts
    /// against: none for one from a private network that names no client,
    /// such as a proxy's own check.
    fn client(&self, headers: &HeaderMap, peer: IpAddr) -> Option<Client> {
        if let Some(account) = self.server.account_of(headers) {
            return Some(Client::Account(account));
        }
        let named = self.behind.as_ref().and_then(|header| {
            let value = headers.get(header)?.to_str().ok()?;
            value.trim().parse::<IpAddr>().ok()
        });
        match named {
            Some(address) => Some(counted(address)),
            None => (!private(peer)).then(|| counted(peer)),
        }
    }

    /// The places a request of `client`'s holds, or none where it is past its
    /// share.
    fn places(&self, client: Client) -> Option<Places> {
        let unknown = matches!(client, Client::Address(_));
        let own = Place::take(&self.requests, client, self.requests_each)?;
        if !unknown {
            return Some((own, None));
        }
        let shared = Place::take(&self.requests, Client::Unknown, self.requests_unknown)?;
        Some((own, Some(shared)))
    }

    /// Takes connections from `listener` until the process ends, and answers
    /// each request with what `answer` makes of it, one task for each
    /// connection.
    ///
    /// Past [`CONNECTIONS`], a new connection waits to be accepted. Past
    /// [`CONNECTIONS_EACH`], one from the same address is closed at once, and
    /// past [`REQUESTS_EACH`], a client's next request is refused as `429
    /// too_many` before its body is read, as one with no token is past
    /// [`REQUESTS_UNKNOWN`]. A connection that cannot be accepted
    /// is logged and the next is waited for: a client that hung up early, or a
    /// process with no files left to open, never ends the service.
    ///
    /// # Errors
    ///
    /// None today: it returns only if the runtime stops it.
    pub async fn serve<Answer, Answering>(
        self,
        listener: TcpListener,
        answer: Answer,
    ) -> io::Result<()>
    where
        Answer: Fn(Request<Incoming>) -> Answering + Clone + Send + Sync + 'static,
        Answering: Future<Output = Response<Body>> + Send + 'static,
    {
        self.server.refreshes();
        let room = Arc::new(tokio::sync::Semaphore::new(self.connections));
        loop {
            let Ok(place) = Arc::clone(&room).acquire_owned().await else {
                return Ok(());
            };
            let (stream, peer) = match listener.accept().await {
                Ok((stream, peer)) => (stream, peer.ip()),
                Err(error) => {
                    match &self.not_accepted {
                        Some(tell) => tell(&error),
                        None => crate::logged::error(&error),
                    }
                    tokio::time::sleep(ACCEPT_AGAIN).await;
                    continue;
                }
            };
            // A proxy's connections are not its clients', so they are not
            // counted by address.
            let from = if self.behind.is_some() || private(peer) {
                None
            } else {
                let each = self.connections_each;
                match Place::take(&self.addresses, counted(peer), each) {
                    Some(from) => Some(from),
                    None => continue,
                }
            };
            let (front, answer) = (self.clone(), answer.clone());
            tokio::spawn(async move {
                front.converse(stream, peer, answer).await;
                drop((from, place));
            });
        }
    }

    /// Answers what one connection asks, until it ends.
    async fn converse<Stream, Answer, Answering>(self, stream: Stream, peer: IpAddr, answer: Answer)
    where
        Stream: AsyncRead + AsyncWrite + Unpin,
        Answer: Fn(Request<Incoming>) -> Answering + Clone,
        Answering: Future<Output = Response<Body>> + Send + 'static,
    {
        let (headers_within, taken_within) = (self.headers_within, self.taken_within);
        let front = &self;
        let service = hyper::service::service_fn(move |request: Request<Incoming>| {
            // The places are taken before the body is read, so a client past
            // its share has nothing more of its own read.
            let places = front
                .client(request.headers(), peer)
                .map(|client| front.places(client));
            // Asked only for a request with a place, and laid out by itself,
            // as a host's own is deep.
            let answering: Option<Pin<Box<dyn Future<Output = Response<Body>> + Send>>> =
                (!matches!(places, Some(None))).then(|| Box::pin(answer(request)) as _);
            async move {
                Ok::<_, std::convert::Infallible>(match (answering, places.flatten()) {
                    (None, _) => too_many(),
                    (Some(answering), None) => answering.await,
                    (Some(answering), Some(places)) => answering.await.map(|body| {
                        Holding {
                            body,
                            left: Bytes::new(),
                            _places: places,
                        }
                        .boxed_unsync()
                    }),
                })
            }
        });
        // A connection that fails is the client's to retry.
        let _ = hyper::server::conn::http1::Builder::new()
            .timer(TokioTimer::new())
            .header_read_timeout(headers_within)
            .max_buf_size(PIECE)
            .serve_connection(TokioIo::new(Taken::new(stream, taken_within)), service)
            .await;
    }
}

/// The answer past [`REQUESTS_EACH`] or [`REQUESTS_UNKNOWN`], after which the connection closes: its
/// request's body was not read.
fn too_many() -> Response<Body> {
    let mut response = refused(&Refusal::new(
        429,
        "too_many",
        "Too many requests are under way from your account or network. Try again in a moment.",
    ));
    response
        .headers_mut()
        .insert(CONNECTION, HeaderValue::from_static("close"));
    response
}

#[cfg(test)]
mod tests {
    use http_body_util::Full;
    use tokio::io::{AsyncReadExt as _, AsyncWriteExt as _};

    use super::*;
    use crate::http::tests::{staged, token_of};

    fn address(text: &str) -> IpAddr {
        text.parse().unwrap()
    }

    fn named(header: &str) -> HeaderMap {
        HeaderMap::from_iter([(
            HeaderName::from_static("fly-client-ip"),
            HeaderValue::from_str(header).unwrap(),
        )])
    }

    fn fly() -> HeaderName {
        HeaderName::from_static("fly-client-ip")
    }

    #[tokio::test]
    async fn a_token_counts_against_its_account_and_anything_else_against_its_address() {
        let (_, server) = staged();
        let front = Front::new(Arc::clone(&server)).behind(fly());
        let proxy = address("172.16.0.2");
        let mut signed_in = named("203.0.113.7");
        signed_in.insert(
            "authorization",
            format!("Bearer {}", token_of(&server, "alice"))
                .parse()
                .unwrap(),
        );
        let alice = Some(Client::Account("alice".to_owned()));
        assert_eq!(front.client(&signed_in, proxy), alice);

        let elsewhere = Some(Client::Address(address("203.0.113.7")));
        assert_eq!(front.client(&named("203.0.113.7"), proxy), elsewhere);
        signed_in.insert("authorization", HeaderValue::from_static("Bearer made-up"));
        assert_eq!(
            front.client(&signed_in, proxy),
            elsewhere,
            "a token nobody signed names nobody"
        );
        assert_eq!(
            front.client(&HeaderMap::new(), proxy),
            None,
            "the proxy's own check"
        );
        assert_eq!(
            front.client(&HeaderMap::new(), address("203.0.113.9")),
            Some(Client::Address(address("203.0.113.9"))),
            "a public address that came around the proxy counts as itself"
        );
        let bare = Front::new(server);
        assert_eq!(
            bare.client(&named("203.0.113.7"), address("198.51.100.4")),
            Some(Client::Address(address("198.51.100.4"))),
            "a header nobody was told to read is the client's own word"
        );
    }

    /// Taking a connection from a socket that takes none fails each time, as
    /// it does where the process has no files left to open.
    #[cfg(unix)]
    #[tokio::test]
    async fn a_host_hears_of_each_connection_that_could_not_be_accepted() {
        let datagrams = std::net::UdpSocket::bind("127.0.0.1:0").unwrap();
        let address = datagrams.local_addr().unwrap();
        let broken = std::net::TcpListener::from(std::os::fd::OwnedFd::from(datagrams));
        broken.set_nonblocking(true).unwrap();
        let broken = TcpListener::from_std(broken).unwrap();
        // Something to read is what wakes the loop to try.
        let sender = std::net::UdpSocket::bind("127.0.0.1:0").unwrap();
        sender.send_to(b"x", address).unwrap();

        let (_, server) = staged();
        let (told, mut errors) = tokio::sync::mpsc::unbounded_channel();
        let front = Front::new(server).not_accepted(move |error| {
            let _ = told.send(error.raw_os_error());
        });
        let serving = tokio::spawn(front.serve(broken, |_| async {
            Response::new(Full::new(Bytes::new()).boxed_unsync())
        }));
        for time in ["the first", "and the loop goes on"] {
            let heard = tokio::time::timeout(Duration::from_secs(5), errors.recv()).await;
            assert!(heard.expect(time).expect(time).is_some(), "{time}");
        }
        serving.abort();
    }

    #[test]
    fn an_ipv6_network_counts_once_and_a_mapped_address_as_the_one_it_holds() {
        assert_eq!(
            counted(address("2001:db8:1:2:3:4:5:6")),
            counted(address("2001:db8:1:2:ffff::1"))
        );
        assert_ne!(
            counted(address("2001:db8:1:2::1")),
            counted(address("2001:db8:1:3::1"))
        );
        assert_eq!(
            counted(address("::ffff:203.0.113.7")),
            counted(address("203.0.113.7"))
        );
        for inside in [
            "127.0.0.1",
            "::1",
            "::ffff:127.0.0.1",
            "10.1.2.3",
            "172.16.0.2",
            "192.168.1.1",
            "100.64.0.1",
            "169.254.1.1",
            "fdaa:76::2",
            "fe80::1",
        ] {
            assert!(private(address(inside)), "{inside}");
        }
        for outside in ["203.0.113.7", "100.128.0.1", "172.32.0.1", "2001:db8::1"] {
            assert!(!private(address(outside)), "{outside}");
        }
    }

    #[test]
    fn a_client_holds_so_many_places_and_one_given_back_makes_room() {
        let held = Held::default();
        let (one, other) = (
            counted(address("203.0.113.7")),
            Client::Account("alice".to_owned()),
        );
        let first = Place::take(&held, one.clone(), 2).unwrap();
        let second = Place::take(&held, one.clone(), 2).unwrap();
        assert!(Place::take(&held, one.clone(), 2).is_none());
        let elsewhere = Place::take(&held, other, 2);
        assert!(elsewhere.is_some(), "another client has its own");
        drop(first);
        assert!(Place::take(&held, one, 2).is_some());
        drop((second, elsewhere));
        assert!(held.lock().unwrap().is_empty(), "nothing is kept");
    }

    /// Serves `front` on a port of its own, answering `/slow` only once
    /// `release` is notified and anything else at once.
    async fn serving(
        front: Front,
        release: Arc<tokio::sync::Notify>,
    ) -> (
        std::net::SocketAddr,
        tokio::task::JoinHandle<io::Result<()>>,
    ) {
        let listener = TcpListener::bind("127.0.0.1:0").await.unwrap();
        let at = listener.local_addr().unwrap();
        let answer = move |request: Request<Incoming>| {
            let release = Arc::clone(&release);
            async move {
                if request.uri().path() == "/slow" {
                    release.notified().await;
                }
                Response::new(Full::new(Bytes::from_static(b"done")).boxed_unsync())
            }
        };
        (at, tokio::spawn(front.serve(listener, answer)))
    }

    /// What `at` answers a request for `path` from the client `from`.
    async fn asked(at: std::net::SocketAddr, path: &str, from: &str) -> String {
        let mut stream = tokio::net::TcpStream::connect(at).await.unwrap();
        let sent = format!(
            "GET {path} HTTP/1.1\r\nhost: a\r\nfly-client-ip: {from}\r\nconnection: close\r\n\r\n"
        );
        stream.write_all(sent.as_bytes()).await.unwrap();
        let mut read = String::new();
        stream.read_to_string(&mut read).await.unwrap();
        read
    }

    #[tokio::test]
    async fn one_address_past_its_share_is_refused_while_another_is_answered() {
        let (_, server) = staged();
        let mut front = Front::new(server).behind(fly());
        front.requests_each = 2;
        let held = Arc::clone(&front.requests);
        let release = Arc::new(tokio::sync::Notify::new());
        let (at, task) = serving(front, Arc::clone(&release)).await;
        let slow: Vec<_> = (0..2)
            .map(|_| tokio::spawn(async move { asked(at, "/slow", "203.0.113.7").await }))
            .collect();
        let full = counted(address("203.0.113.7"));
        while held.lock().unwrap().get(&full) != Some(&2) {
            tokio::task::yield_now().await;
        }
        let refused = asked(at, "/", "203.0.113.7").await;
        assert!(refused.starts_with("HTTP/1.1 429"), "{refused}");
        assert!(refused.contains("too_many"), "{refused}");
        let other = asked(at, "/", "203.0.113.8").await;
        assert!(other.starts_with("HTTP/1.1 200"), "{other}");
        assert!(
            other.contains("content-length: 4"),
            "a held body keeps its length: {other}"
        );
        release.notify_waiters();
        for one in slow {
            assert!(one.await.unwrap().starts_with("HTTP/1.1 200"));
        }
        let again = asked(at, "/", "203.0.113.7").await;
        assert!(again.starts_with("HTTP/1.1 200"), "{again}");
        while !held.lock().unwrap().is_empty() {
            tokio::task::yield_now().await;
        }
        task.abort();
    }

    /// An answer of many pieces.
    const LARGE: usize = 256 * 1024;

    #[tokio::test(start_paused = true)]
    async fn a_client_that_takes_nothing_is_closed_and_one_that_reads_slowly_is_not() {
        let (_, server) = staged();
        let front = Front::new(server).behind(fly());
        let held = Arc::clone(&front.requests);
        let large = |_: Request<Incoming>| async {
            Response::new(Full::new(Bytes::from(vec![b'a'; LARGE])).boxed_unsync())
        };
        let request =
            b"GET / HTTP/1.1\r\nhost: a\r\nfly-client-ip: 203.0.113.7\r\nconnection: close\r\n\r\n";
        let peer = address("172.16.0.2");

        // A pipe that holds 1 KB stands in for a client's full window.
        let (mut client, service) = tokio::io::duplex(1024);
        client.write_all(request).await.unwrap();
        let began = tokio::time::Instant::now();
        let talking = tokio::spawn(front.clone().converse(service, peer, large));
        tokio::time::sleep(TAKEN_WITHIN / 2).await;
        assert_eq!(
            held.lock().unwrap().get(&counted(address("203.0.113.7"))),
            Some(&1),
            "a client that has not read its answer still holds its place"
        );
        talking.await.unwrap();
        assert_eq!(began.elapsed(), TAKEN_WITHIN, "closed, with nothing read");
        assert!(held.lock().unwrap().is_empty(), "its place is given back");
        drop(client);

        let (mut client, service) = tokio::io::duplex(1024);
        client.write_all(request).await.unwrap();
        let talking = tokio::spawn(front.converse(service, peer, large));
        let mut read = 0;
        let mut some = vec![0; 4096];
        loop {
            // Slower than the whole wait allows, and never still for it.
            tokio::time::sleep(TAKEN_WITHIN / 2).await;
            match client.read(&mut some).await.unwrap() {
                0 => break,
                more => read += more,
            }
        }
        assert!(read > LARGE, "all of it, and its headers: {read}");
        talking.await.unwrap();
    }

    #[tokio::test]
    async fn addresses_together_leave_room_for_the_people_signed_in() {
        let (_, server) = staged();
        let mut front = Front::new(server).behind(fly());
        front.requests_unknown = 2;
        let first = front.places(counted(address("203.0.113.1")));
        let second = front.places(counted(address("203.0.113.2")));
        assert!(first.is_some() && second.is_some());
        assert!(
            front.places(counted(address("203.0.113.3"))).is_none(),
            "a third address, with nothing of its own under way"
        );
        assert!(front.places(Client::Account("alice".to_owned())).is_some());
        drop(first);
        assert!(front.places(counted(address("203.0.113.3"))).is_some());
        drop(second);
        assert!(front.requests.lock().unwrap().is_empty());
    }
}
