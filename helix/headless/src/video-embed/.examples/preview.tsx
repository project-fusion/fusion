import './preview.css'

export function Example() {
  return (
    <helix-headless-video-embed
      label="Sintel"
      poster="data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' viewBox='0 0 160 90'%3E%3Cdefs%3E%3ClinearGradient id='s' x1='0' y1='0' x2='0' y2='1'%3E%3Cstop offset='0' stop-color='%233b4a6b'/%3E%3Cstop offset='1' stop-color='%23c98b6b'/%3E%3C/linearGradient%3E%3C/defs%3E%3Crect width='160' height='90' fill='url(%23s)'/%3E%3Ccircle cx='118' cy='34' r='10' fill='%23f3d9a4'/%3E%3Cpath d='M0 70 40 42 70 62 98 46 160 72V90H0z' fill='%2322283a'/%3E%3C/svg%3E"
      provider="youtube"
      video-id="eRsGyueVLvQ"
    ></helix-headless-video-embed>
  )
}
