import './preview.css'

export function Example() {
  return (
    <div className="message">
      <helix-headless-chat-composer
        id="suggestions-message"
        label="Message"
        value="Can you review this, @"
      ></helix-headless-chat-composer>
      <helix-headless-suggestions
        for="suggestions-message"
        label="People"
        open
      >
        <helix-headless-option
          description="Design"
          value="@DanaReyes"
        >
          Dana Reyes
        </helix-headless-option>
        <helix-headless-option
          description="Engineering"
          value="@DanielCho"
        >
          Daniel Cho
        </helix-headless-option>
        <helix-headless-option
          description="Support"
          value="@MiraPatel"
        >
          Mira Patel
        </helix-headless-option>
      </helix-headless-suggestions>
    </div>
  )
}
