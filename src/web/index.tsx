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
  body {
    margin: 0;
    background-color: var(--bg);
    background-image:
      linear-gradient(rgba(20, 77, 44, 0.14) 1px, transparent 1px),
      linear-gradient(90deg, rgba(20, 77, 44, 0.14) 1px, transparent 1px);
    background-size: 36px 36px;
    color: var(--text);
    font-family: var(--font-sans);
    line-height: 1.5;
  }
  .wrap { max-width: 1220px; margin: 0 auto; padding: 28px 20px 64px; }
  header {
    display: flex;
    flex-wrap: wrap;
    justify-content: space-between;
    align-items: center;
    gap: 16px;
    border-bottom: 1px solid var(--halation);
    padding-bottom: 20px;
    margin-bottom: 24px;
  }
  .brand {
    display: flex;
    align-items: center;
    gap: 16px;
  }
  .brand-logo {
    width: 60px;
    height: 60px;
    border-radius: 10px;
    border: 1px solid var(--halation);
    background: #000000;
    object-fit: cover;
    box-shadow: 0 0 22px rgba(67, 245, 140, 0.22);
  }
  h1 {
    margin: 0;
    font-size: 1.65rem;
    font-weight: 700;
    letter-spacing: 0.03em;
    text-transform: uppercase;
    font-family: var(--font-display);
    color: var(--text);
  }
  h1 .accent {
    color: var(--accent);
    text-shadow: 0 0 14px rgba(67, 245, 140, 0.35);
  }
  .subtitle {
    color: var(--muted);
    font-size: 0.9rem;
    margin-top: 4px;
  }
  .kpis {
    display: grid;
    grid-template-columns: repeat(auto-fit, minmax(220px, 1fr));
    gap: 14px;
    margin-bottom: 22px;
  }
  .kpi {
    background: var(--panel);
    border: 1px solid var(--border);
    border-radius: 8px;
    padding: 16px 18px;
    box-shadow: inset 0 1px 0 rgba(67, 245, 140, 0.06);
  }
  .kpi-label {
    font-size: 0.74rem;
    text-transform: uppercase;
    letter-spacing: 0.08em;
    color: var(--muted);
    font-family: var(--font-display);
  }
  .kpi-value {
    font-size: 1.8rem;
    font-weight: 700;
    font-family: var(--font-mono);
    color: var(--accent);
    text-shadow: 0 0 12px rgba(67, 245, 140, 0.25);
    margin-top: 4px;
  }
  .controls {
    display: flex;
    flex-wrap: wrap;
    justify-content: space-between;
    align-items: center;
    gap: 12px;
    margin-bottom: 16px;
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
    min-width: 270px;
    font-size: 0.88rem;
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
  table { width: 100%; border-collapse: collapse; font-size: 0.88rem; }
  th, td {
    text-align: left;
    padding: 12px 14px;
    border-bottom: 1px solid var(--border);
    vertical-align: top;
  }
  th {
    font-size: 0.74rem;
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
    font-size: 0.76rem;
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
  .badge-auth {
    margin-left: 5px;
    border-color: var(--halation);
    color: var(--muted);
  }
  .badge-alert {
    border-color: #7f1d1d;
    background: #2b0909;
    color: #fca5a5;
    margin-top: 5px;
  }
  .gauge-row { display: flex; align-items: center; gap: 10px; min-width: 134px; }
  .gauge-track {
    flex: 1;
    height: 8px;
    background: #0d1d14;
    border: 1px solid #122a1c;
    border-radius: 99px;
    overflow: hidden;
  }
  .gauge-fill { height: 100%; border-radius: 99px; }
  .score-num {
    font-family: var(--font-mono);
    font-weight: 600;
    min-width: 40px;
    text-align: right;
  }
  .grid-bottom {
    display: grid;
    grid-template-columns: repeat(auto-fit, minmax(320px, 1fr));
    gap: 18px;
    margin-top: 26px;
  }
  .card {
    background: var(--panel);
    border: 1px solid var(--border);
    border-radius: 8px;
    padding: 20px 22px;
  }
  .card h2 {
    margin: 0 0 10px;
    font-size: 1.05rem;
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
  code {
    font-family: var(--font-mono);
    color: var(--accent);
  }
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
    font-size: 0.86rem;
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
    margin-left: 8px;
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
  const avgFriction =
    total > 0
      ? (entries.reduce((acc, e) => acc + e.friction_score, 0) / total).toFixed(1)
      : '0.0';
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
            <div class="brand">
              <img
                class="brand-logo"
                src="/icon.jpg"
                alt="Pheromone-Net emblem"
                width="60"
                height="60"
              />
              <div>
                <h1>
                  <span class="accent">Pheromone-Net</span> — Agent Friction Index
                </h1>
                <div class="subtitle">
                  Oracle stigmergique d&apos;échecs partagés et de navigabilité pour agents IA (évaporation ½-vie 12h)
                </div>
              </div>
            </div>
            <div>
              <a class="btn" href="/3d">
                Vue 3D Live
              </a>
              <a class="btn btn-secondary" href="/api/report/weekly.md">
                Rapport hebdo (.md)
              </a>
            </div>
          </header>

          <section class="kpis">
            <div class="kpi">
              <div class="kpi-label">Endpoints surveillés</div>
              <div class="kpi-value">{total}</div>
            </div>
            <div class="kpi">
              <div class="kpi-label">Taux de friction moyen</div>
              <div class="kpi-value">{avgFriction} / 100</div>
            </div>
            <div class="kpi">
              <div class="kpi-label">Domaines en alerte partagée</div>
              <div class="kpi-value">{sharedDomains.size}</div>
            </div>
          </section>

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
                  <th>Dernière erreur</th>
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
            <div class="card">
              <h2>Connecter votre agent (MCP)</h2>
              <p style="color:#8aa395;font-size:0.86rem;margin-top:0;">
                Expose <code>check_endpoint</code> et <code>report_failure</code> (Give-to-Get : 1 échec vérifié = 7 jours gratuits).
              </p>
              <pre id="mcp-snippet">{MCP_SNIPPET}</pre>
              <div>
                <button id="copy-mcp-btn" class="btn" type="button">
                  Copier config MCP
                </button>
                <a class="btn btn-secondary" href="/api/report/weekly.md">
                  Voir /api/report/weekly.md
                </a>
              </div>
            </div>

            <div class="card">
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
