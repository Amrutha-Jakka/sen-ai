function Navbar({ active, onNavigate, user, onLogout }) {
  return (
    <header className="navbar">
      <div className="brand" onClick={() => onNavigate('home')}>
        <span className="brand-mark">SEN</span>
        <span className="brand-name">AI Assistant</span>
      </div>

      <nav className="nav-links">
        <button className={active === 'home' ? 'active' : ''} onClick={() => onNavigate('home')}>
          Home
        </button>
        <button className={active === 'about' ? 'active' : ''} onClick={() => onNavigate('about')}>
          About Us
        </button>
        <button className={active === 'contact' ? 'active' : ''} onClick={() => onNavigate('contact')}>
          Contact
        </button>
      </nav>

      <div className="nav-actions">
        {user ? (
          <>
            <span className="nav-user">{user.email}</span>
            <button className="button secondary" onClick={onLogout}>
              Logout
            </button>
          </>
        ) : (
          <button className={active === 'login' ? 'active' : ''} onClick={() => onNavigate('login')}>
            Login
          </button>
        )}
      </div>
    </header>
  )
}

export default Navbar
