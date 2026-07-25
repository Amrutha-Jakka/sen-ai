function About() {
  return (
    <section className="page about-page">
      <div className="content-panel">
        <h1>About SEN</h1>
        <p>
          SEN brings together modern web design and language model intelligence to
          offer a unified assistant experience. Instead of switching between multiple
          tools, you can access learning, coding support, content creation, and
          productivity help in a single place.
        </p>
        <div className="about-grid">
          <div>
            <h2>Personalized Support</h2>
            <p>Conversations are stored so your assistant can stay aligned with your goals.</p>
          </div>
          <div>
            <h2>Smart Productivity</h2>
            <p>From planning to follow-up, SEN helps you make progress every day.</p>
          </div>
          <div>
            <h2>Modern Stack</h2>
            <p>Built with React and Vite for a fast, responsive web experience.</p>
          </div>
        </div>
      </div>
    </section>
  )
}

export default About
