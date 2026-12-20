import { PolarisHero } from '@/components/polaris-hero'
import { ThemeToggle } from '@/components/theme-toggle'

const features = [
  { title: 'Grounded answers', description: 'Responses are composed strictly from retrieved passages of your document.' },
  { title: 'Citations you can open', description: 'Tap any source marker to see the page, chunk and excerpt it came from.' },
  { title: 'Quiz from chapters', description: 'Turn any section into recall questions that link back to the source.' },
  { title: 'Honest abstention', description: 'If the book does not cover it, Polaris says so instead of guessing.' },
]

export default function Page() {
  return (
    <main className="home-page">
      <nav className="site-nav" aria-label="Primary navigation">
        <a href="#top" className="wordmark"><i aria-hidden="true" />Polaris</a>
        <div className="nav-links"><a href="#why">Why Polaris</a><a href="#library">Library</a><a href="#faq">FAQ</a></div>
        <div className="nav-actions"><ThemeToggle className="site-theme-toggle" /><a href="/study" className="pill pill-solid">Start studying</a></div>
      </nav>
      <div id="top"><PolarisHero /></div>
      <section className="stats" aria-label="At a glance">
        <div><small>Sources</small>Your PDFs only</div><div><small>Citations</small>Page + chunk</div><div><small>When unsure</small>It abstains</div><div><small>Formats</small>PDF · slides · notes</div>
      </section>
      <section className="features-section" id="why">
        <div className="section-center"><span className="section-chip">How it studies with you</span><h2>A tutor that read the same book.</h2><p className="section-lead">Not the internet’s average opinion. Polaris reasons only over the material your course actually assigns.</p></div>
        <div className="feature-grid">
          {features.map((feature, index) => <article className="feature-card" key={feature.title}><h3>{feature.title}</h3><p>{feature.description}</p><span className="feature-index">0{index + 1}</span></article>)}
        </div>
      </section>
      <section className="cta-section" id="library">
        <span className="section-chip">Your library, charted</span><h2>Stop guessing.<br /><em>Navigate.</em></h2><p className="section-lead">Drop in a PDF. Your first grounded answer is about thirty seconds away.</p><a href="/study?upload=1" className="pill pill-solid">Upload &amp; chart a PDF</a>
      </section>
      <footer id="faq"><span>Polaris AI</span><span>Answers grounded in your documents.</span></footer>
    </main>
  )
}
