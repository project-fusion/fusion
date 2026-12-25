import './commands.css'

export function Example() {
  return (
    <div className="message">
      <helix-chat-composer
        id="suggestions-commands"
        label="Message"
        value="/"
      ></helix-chat-composer>
      <helix-suggestions
        for="suggestions-commands"
        label="Commands"
        open
        trigger="/"
        trigger-at="start"
      >
        <helix-option
          description="Shorten the conversation so far, and keep the decisions, the open questions, the files that changed, and what is left to do"
          value="/compact"
        >
          /compact
        </helix-option>
        <helix-option
          description="Save the conversation as a file"
          value="/export"
        >
          /export
        </helix-option>
        <helix-option
          description="Choose the model that answers"
          value="/model"
        >
          /model
        </helix-option>
        <helix-option
          description="Read the changes on this branch and list what to fix"
          value="/review"
        >
          /review
        </helix-option>
        <helix-option
          description="Stop the answer"
          value="/stop"
        >
          /stop
        </helix-option>
        <span slot="footer">Tab completes the command</span>
      </helix-suggestions>
    </div>
  )
}
