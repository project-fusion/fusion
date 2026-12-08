import '@fusion.dev/helix-styles/helix.css'
import '@fusion.dev/helix/card'
import '@fusion.dev/helix/select'
import './styles.css'

document.querySelector('main')?.addEventListener('helix-before-open', () => {
  console.log('The plan list opened.')
})
