function Home({ user }) {
  return (
    <section className="page home-page">
      <div className="hero-card hero-grid">
        <div className="hero-copy-panel">
          <p className="eyebrow">Your Modern AI Companion</p>
          <h1>Stay focused, learn faster, and ship better work with SEN.</h1>
          <p className="hero-copy">
            SEN is a full-stack AI-powered personal assistant for learning, coding,
            project management, content creation, and daily productivity.
          </p>
          {user && <p className="welcome">Hello, {user.email}! Your assistant is ready.</p>}
          <div className="hero-actions">
            <button className="button primary">Get Started</button>
            <button className="button secondary">Explore Features</button>
          </div>
        </div>

        <div className="hero-visual">
          <div className="visual-card visual-card-top">
            <p className="visual-title">AI Task Planner</p>
            <p>Turn your daily ideas into a structured plan in one click.</p>
          </div>
          <div className="visual-card visual-card-bottom">
            <p className="visual-title">Instant Help</p>
            <p>Need code, content, or study support? SEN is ready to respond.</p>
          </div>
        </div>
      </div>

      <div className="feature-grid">
        <article className="feature-card feature-highlight">
          <span className="feature-badge">Smart</span>
          <h2>Learn</h2>
          <p>Ask questions, get explanations, and build new skills with guided learning.</p>
        </article>
        <article className="feature-card feature-highlight">
          <span className="feature-badge">Build</span>
          <h2>Code</h2>
          <p>Draft code, fix bugs, and keep project work moving with AI support.</p>
        </article>
        <article className="feature-card feature-highlight">
          <span className="feature-badge">Organize</span>
          <h2>Organize</h2>
          <p>Track tasks, outline goals, and manage your workflow in one intelligent space.</p>
        </article>
      </div>
    </section>
  )
}

export default Home
