import { useState } from 'react'
import './App.css'
import Navbar from './components/Navbar.jsx'
import Home from './pages/Home.jsx'
import About from './pages/About.jsx'
import Contact from './pages/Contact.jsx'
import Login from './pages/Login.jsx'

function App() {
  const [view, setView] = useState('home')
  const [user, setUser] = useState(null)
  const [contactMessage, setContactMessage] = useState('')

  const handleNavigate = (nextView) => {
    setView(nextView)
    setContactMessage('')
  }

  const handleLogin = (email) => {
    setUser({ email })
    setView('home')
  }

  const handleLogout = () => {
    setUser(null)
    setView('login')
  }

  const handleContactSubmit = (messageData) => {
    setContactMessage(`Thanks ${messageData.name}! We received your message and will respond to ${messageData.email}.`)
    setView('contact')
  }

  return (
    <div className="app-shell">
      <Navbar active={view} onNavigate={handleNavigate} user={user} onLogout={handleLogout} />
      <main className="app-content">
        {view === 'home' && <Home user={user} />}
        {view === 'about' && <About />}
        {view === 'contact' && <Contact onSubmit={handleContactSubmit} />}
        {view === 'login' && <Login onLogin={handleLogin} />}
        {contactMessage && <div className="toast">{contactMessage}</div>}
      </main>
    </div>
  )
}

export default App
