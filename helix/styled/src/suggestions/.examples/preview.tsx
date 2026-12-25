import './preview.css'

export function Example() {
  return (
    <div className="message">
      <helix-chat-composer
        id="suggestions-message"
        label="Message"
        value="Can you review this, @"
      ></helix-chat-composer>
      <helix-suggestions
        for="suggestions-message"
        label="People"
        open
      >
        <helix-option
          description="Design"
          value="@DanaReyes"
        >
          Dana Reyes
        </helix-option>
        <helix-option
          description="Engineering"
          value="@DanielCho"
        >
          Daniel Cho
        </helix-option>
        <helix-option
          description="Support"
          value="@MiraPatel"
        >
          Mira Patel
        </helix-option>
      </helix-suggestions>
    </div>
  )
}
