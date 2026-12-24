import { raw } from 'hono/html';
import type { FC } from 'hono/jsx';
import type { IndexEntry } from '../db/queries.js';

function formatFreshness(updatedAt: number | null, nowMs: number): string {
  if (!updatedAt) return 'jamais';
  const diffSec = Math.max(0, Math.floor((nowMs - updatedAt) / 1000));
  if (diffSec < 60) return `il y a ${diffSec}s`;
  const diffMin = Math.floor(diffSec / 60);
  if (diffMin < 60) return `il y a ${diffMin}m`;
  const diffHr = Math.floor(diffMin / 60);
  if (diffHr < 48) return `il y a ${diffHr}h`;
  return `il y a ${Math.floor(diffHr / 24)}j`;
}

function scoreColor(score: number): string {
  if (score >= 50) return '#ff4d4f';
  if (score >= 20) return '#f5b841';
  return '#43F58C';
}

const MCP_SNIPPET = `{
  "mcpServers": {
    "pheromone-net": {
      "command": "npm",
      "args": ["run", "mcp", "--silent"],
      "cwd": "/srv/pheromone-net"
    }
  }
}`;

const INLINE_STYLES = `
  :root {
    --bg: #000000;
    --panel: #060b08;
    --panel-elev: #0a120d;
    --halation: #144D2C;
    --border: #143622;
    --text: #E6F2EB;
    --muted: #8aa395;
    --accent: #43F58C;
    --font-display: 'Chakra Petch', 'JetBrains Mono', ui-monospace, monospace;
    --font-sans: 'IBM Plex Sans', -apple-system, BlinkMacSystemFont, "Segoe UI", sans-serif;
    --font-mono: 'JetBrains Mono', ui-monospace, SFMono-Regular, Menlo, Consolas, monospace;
  }
  * { box-sizing: border-box; }
  html { scroll-behavior: smooth; }
  body {
    margin: 0;
    background-color: var(--bg);
    background-image:
      linear-gradient(rgba(20, 77, 44, 0.14) 1px, transparent 1px),
      linear-gradient(90deg, rgba(20, 77, 44, 0.14) 1px, transparent 1px);
    background-size: 36px 36px;
    color: var(--text);
    font-family: var(--font-sans);
    line-height: 1.55;
  }
  .wrap { max-width: 1240px; margin: 0 auto; padding: 20px 20px 72px; }
  header {
    display: flex;
    flex-wrap: wrap;
    justify-content: space-between;
    align-items: center;
    gap: 14px;
    border-bottom: 1px solid var(--halation);
    padding-bottom: 16px;
    margin-bottom: 26px;
  }
  .brand { display: flex; align-items: center; gap: 14px; text-decoration: none; color: inherit; }
  .brand-logo {
    width: 52px;
    height: 52px;
    border-radius: 10px;
    border: 1px solid var(--halation);
    background: #000000;
    object-fit: cover;
    box-shadow: 0 0 20px rgba(67, 245, 140, 0.22);
  }
  .brand-title {
    margin: 0;
    font-size: 1.35rem;
    font-weight: 700;
    letter-spacing: 0.04em;
    text-transform: uppercase;
    font-family: var(--font-display);
    color: var(--accent);
    text-shadow: 0 0 14px rgba(67, 245, 140, 0.35);
  }
  .brand-sub { color: var(--muted); font-size: 0.8rem; font-family: var(--font-mono); }
  nav { display: flex; flex-wrap: wrap; align-items: center; gap: 10px; }
  .nav-link {
    color: var(--muted);
    text-decoration: none;
    font-size: 0.82rem;
    font-family: var(--font-mono);
    padding: 5px 8px;
    border-radius: 5px;
  }
  .nav-link:hover { color: var(--accent); background: rgba(20, 77, 44, 0.2); }

  /* Hero Presentation + Live 3D Swarm */
  .hero {
    display: grid;
    grid-template-columns: minmax(0, 1fr) minmax(0, 1.25fr);
    gap: 22px;
    align-items: stretch;
    margin-bottom: 28px;
  }
  @media (max-width: 920px) {
    .hero { grid-template-columns: 1fr; }
  }
  .hero-copy {
    background: var(--panel);
    border: 1px solid var(--border);
    border-radius: 10px;
    padding: 24px;
    display: flex;
    flex-direction: column;
    justify-content: space-between;
    gap: 16px;
  }
  .pill {
    display: inline-flex;
    align-items: center;
    gap: 7px;
    font-family: var(--font-mono);
    font-size: 0.74rem;
    color: var(--accent);
    border: 1px solid var(--halation);
    background: rgba(20, 77, 44, 0.22);
    padding: 4px 10px;
    border-radius: 999px;
    width: fit-content;
  }
  .pill-dot {
    width: 7px;
    height: 7px;
    border-radius: 999px;
    background: var(--accent);
    box-shadow: 0 0 8px var(--accent);
  }
  h1 {
    margin: 0;
    font-size: 1.9rem;
    line-height: 1.18;
    font-weight: 700;
    font-family: var(--font-display);
    color: var(--text);
  }
  h1 .accent {
    color: var(--accent);
    text-shadow: 0 0 14px rgba(67, 245, 140, 0.32);
  }
  .lead {
    margin: 0;
    color: var(--muted);
    font-size: 0.94rem;
  }
  .hero-actions { display: flex; flex-wrap: wrap; gap: 10px; }
  .swarm-stage {
    position: relative;
    background: #020403;
    border: 1px solid var(--halation);
    border-radius: 10px;
    overflow: hidden;
    min-height: 410px;
    box-shadow: 0 0 32px rgba(20, 77, 44, 0.25);
  }
  .swarm-frame {
    display: block;
    width: 100%;
    height: 100%;
    min-height: 410px;
    border: 0;
  }
  .swarm-expand {
    position: absolute;
    bottom: 10px;
    right: 10px;
    z-index: 20;
    background: rgba(4, 10, 7, 0.88);
    color: var(--accent);
    border: 1px solid var(--halation);
    border-radius: 6px;
    padding: 5px 10px;
    font-family: var(--font-mono);
    font-size: 0.74rem;
    text-decoration: none;
  }
  .swarm-expand:hover { border-color: var(--accent); }

  /* KPIs & How-it-works */
  .kpis {
    display: grid;
    grid-template-columns: repeat(auto-fit, minmax(200px, 1fr));
    gap: 14px;
    margin-bottom: 24px;
  }
  .kpi {
    background: var(--panel);
    border: 1px solid var(--border);
    border-radius: 8px;
    padding: 15px 18px;
    box-shadow: inset 0 1px 0 rgba(67, 245, 140, 0.06);
  }
  .kpi-label {
    font-size: 0.72rem;
    text-transform: uppercase;
    letter-spacing: 0.08em;
    color: var(--muted);
    font-family: var(--font-display);
  }
  .kpi-value {
    font-size: 1.7rem;
    font-weight: 700;
    font-family: var(--font-mono);
    color: var(--accent);
    text-shadow: 0 0 12px rgba(67, 245, 140, 0.25);
    margin-top: 4px;
  }
  .section-title {
    margin: 28px 0 12px;
    font-size: 1.12rem;
    font-family: var(--font-display);
    text-transform: uppercase;
    letter-spacing: 0.06em;
    color: var(--accent);
  }
  .steps-grid {
    display: grid;
    grid-template-columns: repeat(auto-fit, minmax(270px, 1fr));
    gap: 14px;
    margin-bottom: 28px;
  }
  .step-card {
    background: var(--panel);
    border: 1px solid var(--border);
    border-radius: 8px;
    padding: 18px;
  }
  .step-num {
    font-family: var(--font-mono);
    font-size: 0.74rem;
    color: var(--accent);
    margin-bottom: 6px;
  }
  .step-card h3 {
    margin: 0 0 6px;
    font-size: 0.98rem;
    font-family: var(--font-display);
    color: var(--text);
  }
  .step-card p { margin: 0; font-size: 0.85rem; color: var(--muted); }

  /* Controls & Table */
  .controls {
    display: flex;
    flex-wrap: wrap;
    justify-content: space-between;
    align-items: center;
    gap: 12px;
    margin-bottom: 14px;
  }
  .tabs { display: flex; flex-wrap: wrap; gap: 8px; }
  .tab {
    background: var(--panel);
    color: var(--muted);
    border: 1px solid var(--border);
    border-radius: 6px;
    padding: 7px 14px;
    font-size: 0.82rem;
    font-family: var(--font-mono);
    cursor: pointer;
    transition: border-color 0.15s ease, color 0.15s ease, box-shadow 0.15s ease;
  }
  .tab.active, .tab:hover {
    color: var(--accent);
    border-color: var(--accent);
    background: rgba(20, 77, 44, 0.28);
    box-shadow: 0 0 12px rgba(67, 245, 140, 0.16);
  }
  .search {
    background: var(--panel);
    color: var(--text);
    border: 1px solid var(--border);
    border-radius: 6px;
    padding: 8px 12px;
    min-width: 260px;
    font-size: 0.86rem;
    font-family: var(--font-mono);
  }
  .search:focus {
    outline: none;
    border-color: var(--accent);
    box-shadow: 0 0 0 2px rgba(67, 245, 140, 0.16);
  }
  .table-wrap {
    overflow-x: auto;
    background: var(--panel);
    border: 1px solid var(--border);
    border-radius: 8px;
  }
  table { width: 100%; border-collapse: collapse; font-size: 0.86rem; }
  th, td {
    text-align: left;
    padding: 12px 14px;
    border-bottom: 1px solid var(--border);
    vertical-align: top;
  }
  th {
    font-size: 0.72rem;
    text-transform: uppercase;
    letter-spacing: 0.08em;
    color: var(--muted);
    font-family: var(--font-display);
    background: var(--panel-elev);
  }
  tbody tr:hover { background: rgba(20, 77, 44, 0.14); }
  tr:last-child td { border-bottom: none; }
  .ep-name { font-weight: 600; color: var(--text); }
  .ep-url {
    font-family: var(--font-mono);
    font-size: 0.75rem;
    color: var(--muted);
    word-break: break-all;
  }
  .badge {
    display: inline-block;
    font-family: var(--font-mono);
    font-size: 0.72rem;
    padding: 2px 8px;
    border-radius: 4px;
    border: 1px solid var(--border);
    background: #030805;
    color: var(--text);
  }
  .badge-auth { margin-left: 5px; border-color: var(--halation); color: var(--muted); }
  .badge-alert { border-color: #7f1d1d; background: #2b0909; color: #fca5a5; margin-top: 5px; }
  .gauge-row { display: flex; align-items: center; gap: 10px; min-width: 130px; }
  .gauge-track {
    flex: 1;
    height: 8px;
    background: #0d1d14;
    border: 1px solid #122a1c;
    border-radius: 99px;
    overflow: hidden;
  }
  .gauge-fill { height: 100%; border-radius: 99px; }
  .score-num { font-family: var(--font-mono); font-weight: 600; min-width: 40px; text-align: right; }

  /* Bottom MCP + B2B Cards */
  .grid-bottom {
    display: grid;
    grid-template-columns: repeat(auto-fit, minmax(320px, 1fr));
    gap: 18px;
    margin-top: 28px;
  }
  .card {
    background: var(--panel);
    border: 1px solid var(--border);
    border-radius: 8px;
    padding: 20px 22px;
  }
  .card h2 {
    margin: 0 0 10px;
    font-size: 1.04rem;
    font-family: var(--font-display);
    text-transform: uppercase;
    letter-spacing: 0.04em;
    color: var(--accent);
  }
  pre {
    background: #000000;
    border: 1px solid var(--halation);
    border-radius: 6px;
    padding: 12px 14px;
    overflow-x: auto;
    font-family: var(--font-mono);
    font-size: 0.79rem;
    color: var(--text);
  }
  code { font-family: var(--font-mono); color: var(--accent); }
  .btn {
    display: inline-block;
    background: var(--accent);
    color: #001408;
    font-weight: 700;
    font-family: var(--font-display);
    letter-spacing: 0.03em;
    border: none;
    border-radius: 6px;
    padding: 9px 15px;
    font-size: 0.85rem;
    cursor: pointer;
    text-decoration: none;
    box-shadow: 0 0 16px rgba(67, 245, 140, 0.22);
  }
  .btn:hover { filter: brightness(1.06); }
  .btn-secondary {
    background: rgba(20, 77, 44, 0.22);
    color: var(--accent);
    border: 1px solid var(--halation);
    box-shadow: none;
  }
  .btn-secondary:hover { border-color: var(--accent); }
  form { display: flex; flex-direction: column; gap: 10px; margin-top: 10px; }
  input[type="email"], input[type="text"] {
    background: #000000;
    color: var(--text);
    border: 1px solid var(--border);
    border-radius: 6px;
    padding: 9px 12px;
    font-size: 0.88rem;
    font-family: var(--font-mono);
  }
  input[type="email"]:focus, input[type="text"]:focus {
    outline: none;
    border-color: var(--accent);
    box-shadow: 0 0 0 2px rgba(67, 245, 140, 0.16);
  }
  .form-msg { font-size: 0.85rem; min-height: 20px; font-family: var(--font-mono); }
`;

const CLIENT_SCRIPT = `
  (function () {
    var activeCategory = 'all';
    var tabs = document.querySelectorAll('.tab');
    var searchInput = document.getElementById('ep-search');
    var rows = document.querySelectorAll('#friction-tbody tr');

    function applyFilter() {
      var q = (searchInput.value || '').trim().toLowerCase();
      rows.forEach(function (row) {
        var cat = row.getAttribute('data-category');
        var text = row.getAttribute('data-search') || '';
        var matchCat = activeCategory === 'all' || cat === activeCategory;
        var matchQuery = !q || text.indexOf(q) !== -1;
        row.style.display = matchCat && matchQuery ? '' : 'none';
      });
    }

    tabs.forEach(function (tab) {
      tab.addEventListener('click', function () {
        tabs.forEach(function (t) { t.classList.remove('active'); });
        tab.classList.add('active');
        activeCategory = tab.getAttribute('data-cat') || 'all';
        applyFilter();
      });
    });

    if (searchInput) {
      searchInput.addEventListener('input', applyFilter);
    }

    var copyBtn = document.getElementById('copy-mcp-btn');
    var mcpCode = document.getElementById('mcp-snippet');
    if (copyBtn && mcpCode) {
      copyBtn.addEventListener('click', function () {
        navigator.clipboard.writeText(mcpCode.textContent || '').then(function () {
          copyBtn.textContent = 'Copié !';
          setTimeout(function () { copyBtn.textContent = 'Copier config MCP'; }, 1800);
        });
      });
    }

    var form = document.getElementById('b2b-form');
    var msg = document.getElementById('b2b-msg');
    if (form && msg) {
      form.addEventListener('submit', function (e) {
        e.preventDefault();
        var email = document.getElementById('b2b-email').value.trim();
        var domain = document.getElementById('b2b-domain').value.trim();
        msg.textContent = 'Enregistrement...';
        msg.style.color = '#8aa395';
        fetch('/api/alerts/signup', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ email: email, domain: domain })
        })
          .then(function (r) { return r.json().then(function (d) { return { ok: r.ok, d: d }; }); })
          .then(function (res) {
            if (res.ok) {
              msg.textContent = 'Inscription confirmée : alertes activées pour ' + domain + '.';
              msg.style.color = '#43F58C';
              form.reset();
            } else {
              msg.textContent = res.d.error || 'Erreur de validation.';
              msg.style.color = '#ff4d4f';
            }
          })
          .catch(function () {
            msg.textContent = 'Erreur réseau, veuillez réessayer.';
            msg.style.color = '#ff4d4f';
          });
      });
    }
  })();
`;

export const AgentFrictionIndexPage: FC<{
  entries: IndexEntry[];
  nowMs?: number;
  publicBaseUrl?: string;
}> = ({ entries, nowMs = Date.now(), publicBaseUrl = process.env.PUBLIC_BASE_URL }) => {
  const baseUrl = (publicBaseUrl ?? '').trim().replace(/\/+$/, '');
  const ogImageUrl = baseUrl ? `${baseUrl}/og-banner.jpg` : '/og-banner.jpg';
  const total = entries.length;
  const activeFrictionCount = entries.filter((e) => e.friction_score > 0).length;
  const authHealthyCount = entries.filter(
    (e) => e.expected_auth === 1 && e.friction_score === 0
  ).length;
  const sharedDomains = new Set(
    entries.map((e) => e.shared_domain_group).filter((g): g is string => Boolean(g))
  );

  return (
    <html lang="fr">
      <head>
        <meta charset="utf-8" />
        <meta name="viewport" content="width=device-width, initial-scale=1" />
        <title>Pheromone-Net — Agent Friction Index</title>
        <meta
          name="description"
          content="Stigmergic failure oracle and navigability index for AI agents across MCP, AI APIs, x402, and Checkout endpoints."
        />
        <link rel="icon" type="image/jpeg" href="/icon.jpg" />
        <link rel="apple-touch-icon" href="/icon.jpg" />
        <meta property="og:type" content="website" />
        {baseUrl ? <meta property="og:url" content={`${baseUrl}/`} /> : null}
        <meta property="og:title" content="Pheromone-Net — Agent Friction Index" />
        <meta
          property="og:description"
          content="Real-time stigmergic friction scores, shared failure domains, and workarounds for AI agents."
        />
        <meta property="og:image" content={ogImageUrl} />
        <meta property="og:image:width" content="1280" />
        <meta property="og:image:height" content="720" />
        <meta name="twitter:card" content="summary_large_image" />
        <meta name="twitter:title" content="Pheromone-Net — Agent Friction Index" />
        <meta
          name="twitter:description"
          content="Stigmergic failure oracle for AI agents across MCP, AI APIs, x402, and Checkout endpoints."
        />
        <meta name="twitter:image" content={ogImageUrl} />
        <link rel="preconnect" href="https://fonts.googleapis.com" />
        <link rel="preconnect" href="https://fonts.gstatic.com" crossorigin="" />
        <link
          rel="stylesheet"
          href="https://fonts.googleapis.com/css2?family=Chakra+Petch:wght@600;700&family=IBM+Plex+Sans:wght@400;500;600&family=JetBrains+Mono:wght@400;600;700&display=swap"
        />
        <style>{raw(INLINE_STYLES)}</style>
      </head>
      <body>
        <div class="wrap">
          <header>
            <a class="brand" href="/">
              <img
                class="brand-logo"
                src="/icon.jpg"
                alt="Pheromone-Net emblem"
                width="52"
                height="52"
              />
              <div>
                <div class="brand-title">Pheromone-Net</div>
                <div class="brand-sub">Agent Friction Index · Stigmergic Oracle</div>
              </div>
            </a>
            <nav>
              <a class="nav-link" href="#swarm-3d">Essaim 3D</a>
              <a class="nav-link" href="#how-it-works">Protocole</a>
              <a class="nav-link" href="#index">Index Live</a>
              <a class="nav-link" href="#mcp">MCP</a>
              <a class="nav-link" href="#alerts">Alertes B2B</a>
              <a class="btn" href="/3d">Plein écran 3D →</a>
            </nav>
          </header>

          {/* Hero Presentation + Embedded Live 3D Ant Swarm */}
          <section id="swarm-3d" class="hero">
            <div class="hero-copy">
              <div style="display:flex;flex-direction:column;gap:14px;">
                <span class="pill">
                  <span class="pill-dot" />
                  OBSERVATOIRE LIVE · {total} ENDPOINTS SONDÉS / 6H
                </span>
                <h1>
                  Empêchez vos <span class="accent">agents IA</span> de brûler des tokens dans des APIs cassées.
                </h1>
                <p class="lead">
                  Comme une colonie de fourmis, l&apos;essaim <strong>Pheromone-Net</strong> sonde en continu les serveurs MCP, APIs IA, facilitateurs x402 et checkouts. Chaque panne prouvée (<code>410</code>, <code>503</code>, <code>ENOTFOUND</code>, WAF) dépose une phéromone qui s&apos;évapore (½-vie 12h) et guide les agents autour des impasses.
                </p>
              </div>
              <div class="hero-actions">
                <a class="btn" href="#mcp">Connecter mon agent (MCP)</a>
                <a class="btn btn-secondary" href="/api/report/weekly.md">Rapport hebdo (.md)</a>
                <a class="btn btn-secondary" href="/api/index">JSON /api/index</a>
              </div>
            </div>

            <div class="swarm-stage">
              <iframe
                class="swarm-frame"
                src="/3d?embed=1"
                title="Pheromone-Net 3D Live Ant Swarm"
                loading="eager"
              />
              <a class="swarm-expand" href="/3d">Plein écran ↗</a>
            </div>
          </section>

          <section class="kpis">
            <div class="kpi">
              <div class="kpi-label">Endpoints surveillés</div>
              <div class="kpi-value">{total}</div>
            </div>
            <div class="kpi">
              <div class="kpi-label">Pannes prouvées actives</div>
              <div class="kpi-value" style="color:#ff4d4f;">{activeFrictionCount}</div>
            </div>
            <div class="kpi">
              <div class="kpi-label">Auth-gated sains (401/403)</div>
              <div class="kpi-value">{authHealthyCount}</div>
            </div>
            <div class="kpi">
              <div class="kpi-label">Domaines en alerte partagée</div>
              <div class="kpi-value" style="color:#f5b841;">{sharedDomains.size}</div>
            </div>
          </section>

          {/* How Stigmergy Works */}
          <h2 id="how-it-works" class="section-title">Comment fonctionne Pheromone-Net</h2>
          <section class="steps-grid">
            <div class="step-card">
              <div class="step-num">01 // SONDES DÉTERMINISTES (0 € LLM)</div>
              <h3>Vraies preuves, zéro bruit</h3>
              <p>
                Toutes les 6 h, l&apos;essaim teste les handshakes JSON-RPC MCP, les headers x402 et les APIs IA avec timeout strict de 10 s. Les <code>401</code>/<code>403</code> attendus sont séparés pour ne remonter que les pannes et dérives réelles.
              </p>
            </div>
            <div class="step-card">
              <div class="step-num">02 // STIGMERGIE &amp; FOURMIS</div>
              <h3>Évaporation 12 h &amp; domaines partagés</h3>
              <p>
                Chaque échec dépose un poids qui décroît selon une demi-vie de 12 h (et récupère ×0,7 dès qu&apos;une sonde repasse au vert). Les pannes corrélées sur un même IP ou CDN sont regroupées automatiquement.
              </p>
            </div>
            <div class="step-card">
              <div class="step-num">03 // GIVE-TO-GET &amp; ANTI-POISONING</div>
              <h3>Pré-vol MCP + Bridge HAR</h3>
              <p>
                Les agents consultent <code>check_endpoint</code> avant d&apos;agir et signalent les échecs (y compris via captures HAR <em>Reverse API Engineer</em>). Chaque signal passe par une contre-sonde indépendante avant d&apos;affecter l&apos;index.
              </p>
            </div>
          </section>

          <h2 id="index" class="section-title">Agent Friction Index — Données Live</h2>
          <section class="controls">
            <div class="tabs">
              <button class="tab active" data-cat="all" type="button">Tous</button>
              <button class="tab" data-cat="mcp" type="button">MCP</button>
              <button class="tab" data-cat="ai_api" type="button">AI API</button>
              <button class="tab" data-cat="x402" type="button">x402</button>
              <button class="tab" data-cat="checkout" type="button">Checkout</button>
            </div>
            <input
              id="ep-search"
              class="search"
              type="search"
              placeholder="Rechercher par nom ou domaine..."
            />
          </section>

          <div class="table-wrap">
            <table>
              <thead>
                <tr>
                  <th>Endpoint</th>
                  <th>Catégorie</th>
                  <th>Score de friction</th>
                  <th>Dernière erreur &amp; preuve</th>
                  <th>Contournement détecté</th>
                  <th>Fraîcheur</th>
                </tr>
              </thead>
              <tbody id="friction-tbody">
                {entries.map((entry) => {
                  const color = scoreColor(entry.friction_score);
                  const pct = Math.min(100, Math.max(0, entry.friction_score));
                  return (
                    <tr
                      key={entry.endpoint_id}
                      data-category={entry.category}
                      data-search={`${entry.name} ${entry.url} ${entry.shared_domain_group ?? ''}`.toLowerCase()}
                    >
                      <td>
                        <div class="ep-name">{entry.name}</div>
                        <div class="ep-url">{entry.url}</div>
                        {entry.shared_domain_group ? (
                          <div class="badge badge-alert">
                            alerte partagée : {entry.shared_domain_group}
                          </div>
                        ) : null}
                      </td>
                      <td>
                        <span class="badge">{entry.category}</span>
                        {entry.expected_auth === 1 ? (
                          <span class="badge badge-auth">auth-gated</span>
                        ) : null}
                      </td>
                      <td>
                        <div class="gauge-row">
                          <div class="gauge-track">
                            <div
                              class="gauge-fill"
                              style={`width:${pct}%;background:${color};`}
                            />
                          </div>
                          <span class="score-num" style={`color:${color};`}>
                            {entry.friction_score.toFixed(1)}
                          </span>
                        </div>
                      </td>
                      <td>
                        <span class="badge">{entry.last_failure_type ?? 'none'}</span>
                        {entry.friction_score > 0 && entry.last_http_status ? (
                          <span class="badge badge-auth">HTTP {entry.last_http_status}</span>
                        ) : null}
                        {entry.friction_score > 0 && entry.last_snippet ? (
                          <div class="ep-url" style="margin-top:4px;max-width:300px;">
                            {entry.last_snippet.replace(/\s+/g, ' ').slice(0, 120)}
                          </div>
                        ) : null}
                      </td>
                      <td>{entry.last_workaround ?? '—'}</td>
                      <td style="white-space:nowrap;color:#8aa395;font-family:var(--font-mono);font-size:0.79rem;">
                        {formatFreshness(entry.updated_at, nowMs)}
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>

          <section class="grid-bottom">
            <div id="mcp" class="card">
              <h2>Connecter votre agent (MCP)</h2>
              <p style="color:#8aa395;font-size:0.86rem;margin-top:0;">
                Expose <code>check_endpoint</code> et <code>report_failure</code> (Give-to-Get : 1 échec vérifié = 7 jours gratuits).
              </p>
              <pre id="mcp-snippet">{MCP_SNIPPET}</pre>
              <div style="display:flex;flex-wrap:wrap;gap:8px;">
                <button id="copy-mcp-btn" class="btn" type="button">
                  Copier config MCP
                </button>
                <a class="btn btn-secondary" href="/api/report/weekly.md">
                  Voir /api/report/weekly.md
                </a>
              </div>
            </div>

            <div id="alerts" class="card">
              <h2>Alertes de régression pour votre domaine</h2>
              <p style="color:#8aa395;font-size:0.86rem;margin-top:0;">
                Soyez notifié dès que les agents IA rencontrent une hausse de friction (WAF, handshake MCP, x402) sur votre domaine.
              </p>
              <form id="b2b-form">
                <input
                  id="b2b-email"
                  type="email"
                  required
                  placeholder="ops@votre-domaine.com"
                />
                <input
                  id="b2b-domain"
                  type="text"
                  required
                  placeholder="api.votre-domaine.com"
                />
                <button class="btn" type="submit">Activer les alertes</button>
                <div id="b2b-msg" class="form-msg" />
              </form>
            </div>
          </section>
        </div>
        <script>{raw(CLIENT_SCRIPT)}</script>
      </body>
    </html>
  );
};

export function renderAgentFrictionIndex(
  entries: IndexEntry[],
  options: { nowMs?: number; publicBaseUrl?: string } = {}
) {
  return (
    <AgentFrictionIndexPage
      entries={entries}
      nowMs={options.nowMs}
      publicBaseUrl={options.publicBaseUrl}
    />
  );
}
