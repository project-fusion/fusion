export function Example() {
  return (
    <helix-video-playlist
      default-active="sintel"
      label="Episodes"
    >
      <helix-video
        extra-controls="previous next"
        label="Episode player"
        slot="player"
      ></helix-video>
      <helix-video-playlist-item
        poster="/media/sintel-short.jpg"
        src="/media/sintel-short.mp4"
        value="sintel"
      >
        Sintel <span slot="meta">0:06</span>
      </helix-video-playlist-item>
      <helix-video-playlist-item
        poster="/media/tears-of-steel.jpg"
        src="/media/tears-of-steel.mp4"
        value="tears"
      >
        Tears of Steel <span slot="meta">0:06</span>
      </helix-video-playlist-item>
      <helix-video-playlist-item
        disabled
        poster="/media/tears-of-steel.jpg"
        src="/media/tears-of-steel.mp4"
        value="unavailable"
      >
        Not available in your region <span slot="meta">0:06</span>
      </helix-video-playlist-item>
    </helix-video-playlist>
  )
}
