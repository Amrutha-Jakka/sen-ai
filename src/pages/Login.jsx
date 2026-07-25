import { useState } from 'react'

function Login({ onLogin }) {
  const [email, setEmail] = useState('')
  const [password, setPassword] = useState('')
  const [error, setError] = useState('')

  const handleSubmit = (event) => {
    event.preventDefault()
    if (!email || !password) {
      setError('Please enter both email and password.')
      return
    }
    setError('')
    onLogin(email)
  }

  return (
    <section className="page login-page">
      <div className="content-panel login-panel">
        <h1>Login to SEN</h1>
        <p>Sign in to unlock your personalized AI assistant experience.</p>
        <form className="login-form" onSubmit={handleSubmit}>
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
            Password
            <input
              type="password"
              value={password}
              onChange={(event) => setPassword(event.target.value)}
              placeholder="Enter your password"
            />
          </label>
          {error && <p className="form-error">{error}</p>}
          <button type="submit" className="button primary">
            Login
          </button>
        </form>
      </div>
    </section>
  )
}

export default Login
