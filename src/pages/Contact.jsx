import { useState } from 'react'

function Contact({ onSubmit }) {
  const [name, setName] = useState('')
  const [email, setEmail] = useState('')
  const [message, setMessage] = useState('')

  const handleSubmit = (event) => {
    event.preventDefault()
    if (!name || !email || !message) return
    onSubmit({ name, email, message })
    setName('')
    setEmail('')
    setMessage('')
  }

  return (
    <section className="page contact-page">
      <div className="content-panel">
        <h1>Contact Us</h1>
        <p>Send a message and we will get back to you shortly.</p>
        <form className="contact-form" onSubmit={handleSubmit}>
          <label>
            Name
            <input
              type="text"
              value={name}
              onChange={(event) => setName(event.target.value)}
              placeholder="Your name"
            />
          </label>
          <label>
            Email
            <input
              type="email"
              value={email}
              onChange={(event) => setEmail(event.target.value)}
              placeholder="you@example.com"
            />
          </label>
          <label>
            Message
            <textarea
              value={message}
              onChange={(event) => setMessage(event.target.value)}
              placeholder="How can we help?"
            />
          </label>
          <button type="submit" className="button primary">
            Send Message
          </button>
        </form>
      </div>
    </section>
  )
}

export default Contact
