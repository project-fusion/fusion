import './preview.css'

export function Example() {
  return (
    <helix-headless-video-playlist
      default-active="sintel"
      label="Episodes"
    >
      <helix-headless-video
        extra-controls="previous next"
        label="Episode player"
        slot="player"
      ></helix-headless-video>
      <helix-headless-video-playlist-item
        poster="/media/sintel-short.jpg"
        src="/media/sintel-short.mp4"
        value="sintel"
      >
        Sintel <span slot="meta">0:06</span>
      </helix-headless-video-playlist-item>
      <helix-headless-video-playlist-item
        poster="/media/tears-of-steel.jpg"
        src="/media/tears-of-steel.mp4"
        value="tears"
      >
        Tears of Steel <span slot="meta">0:06</span>
      </helix-headless-video-playlist-item>
      <helix-headless-video-playlist-item
        disabled
        poster="/media/tears-of-steel.jpg"
        src="/media/tears-of-steel.mp4"
        value="unavailable"
      >
        Not available in your region <span slot="meta">0:06</span>
      </helix-headless-video-playlist-item>
    </helix-headless-video-playlist>
  )
}
