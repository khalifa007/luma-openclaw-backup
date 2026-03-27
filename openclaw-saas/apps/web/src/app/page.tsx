import Image from 'next/image';
import Link from 'next/link';
import Header from '@/components/layout/Header';
import Footer from '@/components/layout/Footer';
import Button from '@/components/ui/Button';

export default function Home() {
  const features = [
    {
      icon: '🚀',
      title: 'Instant Deploy',
      description: 'Launch your AI assistant in seconds with one-click provisioning.',
      gradient: 'from-blue-400 to-cyan-300',
    },
    {
      icon: '🔒',
      title: 'Secure by Default',
      description: 'Token-based auth, isolated containers, and encrypted connections.',
      gradient: 'from-emerald-400 to-teal-300',
    },
    {
      icon: '💬',
      title: 'Multi-Channel',
      description: 'Web UI + Telegram bot out of the box. Chat anywhere.',
      gradient: 'from-violet-400 to-purple-300',
    },
    {
      icon: '🧠',
      title: 'Any AI Model',
      description: 'Anthropic, OpenAI, Google, OpenRouter — bring your own key.',
      gradient: 'from-amber-400 to-orange-300',
    },
  ];

  const steps = [
    { step: '01', title: 'Sign Up', desc: 'Create your account with Google OAuth in one click.' },
    { step: '02', title: 'Configure', desc: 'Choose your AI model, set your Telegram bot, and customize.' },
    { step: '03', title: 'Deploy', desc: 'Your instance is live in seconds with its own URL.' },
  ];

  return (
    <div className="min-h-screen">
      <Header />

      <main className="pt-16">
        {/* Hero Section */}
        <section className="relative overflow-hidden">
          {/* Animated background blobs */}
          <div className="absolute inset-0 overflow-hidden pointer-events-none">
            <div className="absolute -top-40 -right-40 w-96 h-96 rounded-full bg-[var(--primary)]/10 blur-3xl animate-pulse" />
            <div className="absolute -bottom-40 -left-40 w-96 h-96 rounded-full bg-[var(--accent)]/10 blur-3xl animate-pulse" style={{ animationDelay: '1s' }} />
            <div className="absolute top-1/2 left-1/2 -translate-x-1/2 -translate-y-1/2 w-[600px] h-[600px] rounded-full bg-[var(--primary-light)]/8 blur-3xl" />
          </div>

          <div className="relative max-w-6xl mx-auto px-4 sm:px-6 lg:px-8 pt-16 pb-24 md:pt-24 md:pb-32">
            <div className="text-center max-w-3xl mx-auto">
              {/* Badge */}
              <div className="inline-flex items-center gap-2 px-4 py-2 rounded-full bg-white/70 backdrop-blur-sm border border-[var(--primary)]/20 text-sm font-medium text-[var(--primary-dark)] mb-8 shadow-sm">
                <span className="w-2 h-2 rounded-full bg-[var(--success)] animate-pulse" />
                Now with multi-model support
              </div>

              <h1 className="text-5xl md:text-6xl lg:text-7xl font-bold mb-6 leading-[1.1] tracking-tight">
                Your AI,{' '}
                <span className="bg-gradient-to-r from-[var(--primary)] to-[var(--primary-dark)] bg-clip-text text-transparent">
                  Deployed
                </span>
                <br />
                in Seconds
              </h1>

              <p className="text-lg md:text-xl text-[var(--text-secondary)] mb-10 max-w-2xl mx-auto leading-relaxed"
                style={{ fontFamily: 'var(--font-body)' }}>
                OpenClaw gives you your own AI assistant with web UI and Telegram bot —
                fully managed, instantly provisioned, completely yours.
              </p>

              {/* CTA Buttons */}
              <div className="flex flex-col sm:flex-row gap-4 justify-center mb-16">
                <Link href="/dashboard">
                  <Button variant="primary" size="lg" className="text-lg px-8 py-4 shadow-lg shadow-[var(--primary)]/25 hover:shadow-xl hover:shadow-[var(--primary)]/30 transition-all duration-300 hover:-translate-y-0.5">
                    Get Started Free →
                  </Button>
                </Link>
                <Link href="#how-it-works">
                  <Button variant="secondary" size="lg" className="text-lg px-8 py-4 backdrop-blur-sm bg-white/60 hover:bg-white/80 transition-all duration-300">
                    How It Works
                  </Button>
                </Link>
              </div>

              {/* Hamster Illustration */}
              <div className="relative mx-auto w-full max-w-lg">
                <div className="absolute inset-0 bg-gradient-to-t from-[var(--bg-gradient-from)] via-transparent to-transparent z-10" />
                <div className="relative w-full h-48 md:h-64">
                  <Image
                    src="/images/hamsters-group.png"
                    alt="Cute kawaii hamsters"
                    fill
                    className="object-contain object-bottom drop-shadow-2xl"
                    priority
                  />
                </div>
              </div>
            </div>
          </div>
        </section>

        {/* Features Section */}
        <section id="features" className="py-24 relative">
          <div className="absolute inset-0 bg-gradient-to-b from-transparent via-white/40 to-transparent pointer-events-none" />
          <div className="relative max-w-6xl mx-auto px-4 sm:px-6 lg:px-8">
            <div className="text-center mb-16">
              <h2 className="text-3xl md:text-4xl font-bold mb-4">
                Everything You Need
              </h2>
              <p className="text-[var(--text-secondary)] max-w-xl mx-auto text-lg">
                A complete platform for running your own AI assistant.
              </p>
            </div>

            <div className="grid grid-cols-1 md:grid-cols-2 gap-6">
              {features.map((feature, index) => (
                <div
                  key={index}
                  className="group relative p-6 rounded-3xl bg-white/70 backdrop-blur-sm border border-white/50 shadow-sm hover:shadow-lg hover:-translate-y-1 transition-all duration-300"
                >
                  <div className={`w-14 h-14 rounded-2xl bg-gradient-to-br ${feature.gradient} flex items-center justify-center text-2xl mb-4 shadow-sm group-hover:scale-110 transition-transform duration-300`}>
                    {feature.icon}
                  </div>
                  <h3 className="text-xl font-bold mb-2">{feature.title}</h3>
                  <p className="text-[var(--text-secondary)] leading-relaxed">{feature.description}</p>
                </div>
              ))}
            </div>
          </div>
        </section>

        {/* How It Works */}
        <section id="how-it-works" className="py-24 bg-gradient-to-b from-[var(--bg-card)]/60 to-transparent">
          <div className="max-w-4xl mx-auto px-4 sm:px-6 lg:px-8">
            <div className="text-center mb-16">
              <h2 className="text-3xl md:text-4xl font-bold mb-4">
                Up and Running in <span className="text-[var(--primary)]">3 Steps</span>
              </h2>
              <p className="text-[var(--text-secondary)] text-lg">
                From zero to your own AI assistant in under a minute.
              </p>
            </div>

            <div className="space-y-8">
              {steps.map((item, index) => (
                <div
                  key={index}
                  className="flex items-start gap-6 p-6 rounded-3xl bg-white/60 backdrop-blur-sm border border-white/50 shadow-sm hover:shadow-md transition-all duration-300"
                >
                  <div className="flex-shrink-0 w-16 h-16 rounded-2xl bg-gradient-to-br from-[var(--primary)] to-[var(--primary-dark)] flex items-center justify-center text-white font-bold text-lg shadow-md">
                    {item.step}
                  </div>
                  <div>
                    <h3 className="text-xl font-bold mb-1">{item.title}</h3>
                    <p className="text-[var(--text-secondary)] leading-relaxed">{item.desc}</p>
                  </div>
                </div>
              ))}
            </div>
          </div>
        </section>

        {/* Pricing Section */}
        <section id="pricing" className="py-24">
          <div className="max-w-5xl mx-auto px-4 sm:px-6 lg:px-8">
            <div className="text-center mb-16">
              <h2 className="text-3xl md:text-4xl font-bold mb-4">
                Simple <span className="text-[var(--accent)]">Pricing</span>
              </h2>
              <p className="text-[var(--text-secondary)] max-w-xl mx-auto text-lg">
                Pay for what you use. No hidden fees, no surprises.
              </p>
            </div>

            <div className="grid grid-cols-1 md:grid-cols-3 gap-6 max-w-4xl mx-auto">
              {/* Free Plan */}
              <div className="p-8 rounded-3xl bg-white/60 backdrop-blur-sm border border-white/50 shadow-sm text-center hover:shadow-md transition-all duration-300">
                <div className="text-4xl mb-3">🌱</div>
                <h3 className="text-xl font-bold mb-1">Starter</h3>
                <div className="text-4xl font-bold mb-1">$0</div>
                <div className="text-sm text-[var(--text-muted)] mb-6">forever free</div>
                <ul className="text-left text-[var(--text-secondary)] space-y-3 mb-8 text-sm">
                  <li className="flex items-center gap-2"><span className="text-[var(--success)]">✓</span> 1 Instance</li>
                  <li className="flex items-center gap-2"><span className="text-[var(--success)]">✓</span> 512MB RAM</li>
                  <li className="flex items-center gap-2"><span className="text-[var(--success)]">✓</span> Community Support</li>
                </ul>
                <Link href="/dashboard">
                  <Button variant="secondary" className="w-full rounded-2xl">Get Started</Button>
                </Link>
              </div>

              {/* Pro Plan */}
              <div className="relative p-8 rounded-3xl bg-white/80 backdrop-blur-sm border-2 border-[var(--primary)] shadow-lg shadow-[var(--primary)]/10 text-center scale-[1.02] hover:shadow-xl transition-all duration-300">
                <div className="absolute -top-3.5 left-1/2 -translate-x-1/2 bg-gradient-to-r from-[var(--primary)] to-[var(--primary-dark)] text-white text-xs font-bold px-4 py-1.5 rounded-full shadow-sm">
                  POPULAR
                </div>
                <div className="text-4xl mb-3">🐹</div>
                <h3 className="text-xl font-bold mb-1">Pro</h3>
                <div className="text-4xl font-bold mb-1">$19</div>
                <div className="text-sm text-[var(--text-muted)] mb-6">per month</div>
                <ul className="text-left text-[var(--text-secondary)] space-y-3 mb-8 text-sm">
                  <li className="flex items-center gap-2"><span className="text-[var(--success)]">✓</span> 5 Instances</li>
                  <li className="flex items-center gap-2"><span className="text-[var(--success)]">✓</span> 2GB RAM each</li>
                  <li className="flex items-center gap-2"><span className="text-[var(--success)]">✓</span> Priority Support</li>
                  <li className="flex items-center gap-2"><span className="text-[var(--success)]">✓</span> Custom Domains</li>
                </ul>
                <Link href="/dashboard">
                  <Button variant="primary" className="w-full rounded-2xl shadow-md">Get Started</Button>
                </Link>
              </div>

              {/* Enterprise Plan */}
              <div className="p-8 rounded-3xl bg-white/60 backdrop-blur-sm border border-white/50 shadow-sm text-center hover:shadow-md transition-all duration-300">
                <div className="text-4xl mb-3">🏢</div>
                <h3 className="text-xl font-bold mb-1">Enterprise</h3>
                <div className="text-4xl font-bold mb-1">Custom</div>
                <div className="text-sm text-[var(--text-muted)] mb-6">contact us</div>
                <ul className="text-left text-[var(--text-secondary)] space-y-3 mb-8 text-sm">
                  <li className="flex items-center gap-2"><span className="text-[var(--success)]">✓</span> Unlimited Instances</li>
                  <li className="flex items-center gap-2"><span className="text-[var(--success)]">✓</span> Custom Resources</li>
                  <li className="flex items-center gap-2"><span className="text-[var(--success)]">✓</span> Dedicated Support</li>
                  <li className="flex items-center gap-2"><span className="text-[var(--success)]">✓</span> SLA Guarantee</li>
                </ul>
                <Button variant="secondary" className="w-full rounded-2xl">Contact Sales</Button>
              </div>
            </div>
          </div>
        </section>

        {/* CTA Section */}
        <section className="py-24 relative overflow-hidden">
          <div className="absolute inset-0 bg-gradient-to-r from-[var(--primary)]/5 via-[var(--primary-light)]/10 to-[var(--accent)]/5 pointer-events-none" />
          <div className="absolute -top-20 -right-20 w-72 h-72 rounded-full bg-[var(--primary)]/10 blur-3xl" />
          <div className="absolute -bottom-20 -left-20 w-72 h-72 rounded-full bg-[var(--accent)]/10 blur-3xl" />

          <div className="relative max-w-3xl mx-auto px-4 text-center">
            <div className="text-5xl mb-6">🐹</div>
            <h2 className="text-3xl md:text-4xl font-bold mb-4">
              Ready to Deploy Your AI?
            </h2>
            <p className="text-[var(--text-secondary)] mb-10 text-lg max-w-xl mx-auto">
              Join developers who trust OpenClaw for their managed AI deployments.
              Start free, scale when you need to.
            </p>
            <Link href="/dashboard">
              <Button variant="primary" size="lg" className="text-lg px-10 py-4 shadow-lg shadow-[var(--primary)]/25 hover:shadow-xl hover:-translate-y-0.5 transition-all duration-300">
                Start Free Trial →
              </Button>
            </Link>
          </div>
        </section>
      </main>

      <Footer />
    </div>
  );
}
