"use strict";

const SUPPORT_KEY = "zds.supported.v1";
const VISITOR_KEY = "zds.visitorId.v1";

const categoryIcons = {
  Promet: "🚌",
  Okoliš: "🌳",
  "Djeca i mladi": "🛝",
  "Sport i rekreacija": "🏊",
  Kultura: "🎭",
  "Komunalna infrastruktura": "🛠️",
  Sigurnost: "🛡️",
  Ostalo: "💬"
};

const state = {
  proposals: [],
  search: "",
  category: "all",
  sort: "newest",
  adminStatus: "all",
  adminKey: "",
  adminStats: null
};

const el = {
  proposalForm: document.querySelector("#proposalForm"),
  proposalText: document.querySelector("#proposalText"),
  proposalCategory: document.querySelector("#proposalCategory"),
  proposalDescription: document.querySelector("#proposalDescription"),
  website: document.querySelector("#website"),
  rulesAccepted: document.querySelector("#rulesAccepted"),
  charCount: document.querySelector("#charCount"),
  proposalList: document.querySelector("#proposalList"),
  approvedCount: document.querySelector("#approvedCount"),
  supportCount: document.querySelector("#supportCount"),
  categoryCount: document.querySelector("#categoryCount"),
  visitorCount: document.querySelector("#visitorCount"),
  searchInput: document.querySelector("#searchInput"),
  categoryFilter: document.querySelector("#categoryFilter"),
  sortFilter: document.querySelector("#sortFilter"),
  adminLoginDialog: document.querySelector("#adminLoginDialog"),
  adminPanelDialog: document.querySelector("#adminPanelDialog"),
  adminLoginForm: document.querySelector("#adminLoginForm"),
  adminCode: document.querySelector("#adminCode"),
  adminList: document.querySelector("#adminList"),
  adminStatusFilter: document.querySelector("#adminStatusFilter"),
  adminVisitors: document.querySelector("#adminVisitors"),
  adminTotal: document.querySelector("#adminTotal"),
  adminPending: document.querySelector("#adminPending"),
  adminApproved: document.querySelector("#adminApproved"),
  adminRejected: document.querySelector("#adminRejected"),
  adminSupports: document.querySelector("#adminSupports"),
  adminConversion: document.querySelector("#adminConversion"),
  adminApprovalRate: document.querySelector("#adminApprovalRate"),
  adminModerationTime: document.querySelector("#adminModerationTime"),
  adminCategoryStats: document.querySelector("#adminCategoryStats"),
  toastWrap: document.querySelector("#toastWrap"),
  menuButton: document.querySelector("#menuButton"),
  navLinks: document.querySelector("#navLinks")
};

initialise();

async function initialise() {
  populateCategoryFilter();
  bindEvents();

  document.querySelector("#currentYear").textContent =
    new Date().getFullYear();

  setPublicLoadingState();

  try {
    await loadPublicProposals();
    renderAll();
    trackAnonymousVisit().catch(error => {
      console.error(error);
      el.visitorCount.textContent = "—";
});
  } catch (error) {
    console.error(error);

    el.proposalList.innerHTML =
      '<div class="empty">Prijedloge trenutačno nije moguće učitati.</div>';

    toast(
      error.message || "Učitavanje prijedloga nije uspjelo.",
      "error"
    );
  }
}

function bindEvents() {
  el.proposalText.addEventListener("input", () => {
    el.charCount.textContent = el.proposalText.value.length;
  });

  el.proposalForm.addEventListener(
    "submit",
    handleProposalSubmit
  );

  el.searchInput.addEventListener("input", event => {
    state.search = event.target.value
      .trim()
      .toLocaleLowerCase("hr");

    renderPublicProposals();
  });

  el.categoryFilter.addEventListener("change", event => {
    state.category = event.target.value;
    renderPublicProposals();
  });

  el.sortFilter.addEventListener("change", event => {
    state.sort = event.target.value;
    renderPublicProposals();
  });

  document
    .querySelector("#openAdminButton")
    .addEventListener("click", () => {
      el.adminLoginDialog.showModal();
      el.navLinks.classList.remove("open");
    });

  el.adminLoginForm.addEventListener(
    "submit",
    handleAdminLogin
  );

  el.adminStatusFilter.addEventListener(
    "change",
    event => {
      state.adminStatus = event.target.value;
      renderAdmin();
    }
  );

  document
    .querySelector("#exportCsvButton")
    .addEventListener("click", exportCsv);
  document
    .querySelector("#exportButton")
    .addEventListener("click", exportJson);

  const resetButton =
    document.querySelector("#resetButton");

  if (resetButton) {
    resetButton.hidden = true;
  }

  document
    .querySelectorAll("[data-close]")
    .forEach(button => {
      button.addEventListener("click", () => {
        document
          .querySelector(
            "#" + button.dataset.close
          )
          .close();
      });
    });

  el.menuButton.addEventListener("click", () => {
    el.navLinks.classList.toggle("open");
  });

  el.navLinks
    .querySelectorAll("a")
    .forEach(link => {
      link.addEventListener("click", () => {
        el.navLinks.classList.remove("open");
      });
    });
}
async function trackAnonymousVisit() {
  const visitorId = getOrCreateVisitorId();

  const response = await fetch("/api/visitors", {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      Accept: "application/json"
    },
    body: JSON.stringify({ visitorId })
  });

  const result = await readJson(response);

  if (!response.ok) {
    throw new Error(
      result.error ||
        "Broj posjetitelja nije moguće učitati."
    );
  }

  el.visitorCount.textContent = Number(
    result.uniqueVisitors || 0
  ).toLocaleString("hr-HR");
}

function getOrCreateVisitorId() {
  try {
    let visitorId =
      localStorage.getItem(VISITOR_KEY);

    if (!visitorId) {
      visitorId = crypto.randomUUID();

      localStorage.setItem(
        VISITOR_KEY,
        visitorId
      );
    }

    return visitorId;
  } catch {
    return crypto.randomUUID();
  }
}
async function loadPublicProposals() {
  const response = await fetch("/api/proposals", {
    headers: {
      Accept: "application/json"
    }
  });

  const result = await readJson(response);

  if (!response.ok) {
    throw new Error(
      result.error ||
        "Učitavanje prijedloga nije uspjelo."
    );
  }

  state.proposals = Array.isArray(result)
    ? result.map(proposal =>
        normalizeProposal(
          proposal,
          "approved"
        )
      )
    : [];
}

async function handleProposalSubmit(event) {
  event.preventDefault();

  const text = el.proposalText.value.trim();
  const category = el.proposalCategory.value;
  const description =
    el.proposalDescription.value.trim();

  if (el.website.value) {
    toast("Slanje nije uspjelo.", "error");
    return;
  }

  if (text.length < 12) {
    toast(
      "Prijedlog treba imati najmanje 12 znakova.",
      "error"
    );

    el.proposalText.focus();
    return;
  }

  if (!category) {
    toast("Odaberi kategoriju.", "error");
    el.proposalCategory.focus();
    return;
  }

  if (!el.rulesAccepted.checked) {
    toast(
      "Potvrdi pravila zajednice.",
      "error"
    );

    el.rulesAccepted.focus();
    return;
  }

  const submitButton =
    el.proposalForm.querySelector(
      '[type="submit"]'
    );

  try {
    if (submitButton) {
      submitButton.disabled = true;
    }

    const response = await fetch(
      "/api/proposals",
      {
        method: "POST",
        headers: {
          "Content-Type":
            "application/json",
          Accept: "application/json"
        },
        body: JSON.stringify({
          text,
          category,
          description
        })
      }
    );

    const result = await readJson(response);

    if (!response.ok) {
      throw new Error(
        result.error ||
          "Slanje prijedloga nije uspjelo."
      );
    }

    el.proposalForm.reset();
    el.charCount.textContent = "0";

    toast(
      "Prijedlog je zaprimljen i čeka pregled administratora."
    );
  } catch (error) {
    console.error(error);

    toast(
      error.message ||
        "Dogodila se pogreška pri slanju.",
      "error"
    );
  } finally {
    if (submitButton) {
      submitButton.disabled = false;
    }
  }
}

async function handleAdminLogin(event) {
  event.preventDefault();

  const adminKey = el.adminCode.value;

  el.adminList.innerHTML =
    '<div class="empty">Učitavanje prijedloga…</div>';

  try {
        await Promise.all([
      loadAdminProposals(adminKey),
      loadAdminStats(adminKey)
    ]);

    state.adminKey = adminKey;
    state.adminStatus =
      el.adminStatusFilter.value;

    el.adminLoginDialog.close();
    el.adminCode.value = "";

    renderAll();
    el.adminPanelDialog.showModal();
  } catch (error) {
    console.error(error);

    toast(
      error.message ||
        "Administraciju nije moguće učitati.",
      "error"
    );
  }
}

async function loadAdminProposals(
  adminKey = state.adminKey
) {
  const response = await fetch(
    "/api/admin/proposals",
    {
      headers: {
        Accept: "application/json",
        "X-Admin-Key": adminKey
      }
    }
  );

  const result = await readJson(response);

  if (!response.ok) {
    throw new Error(
      result.error ||
        "Učitavanje administracije nije uspjelo."
    );
  }

  state.proposals = Array.isArray(result)
    ? result.map(proposal =>
        normalizeProposal(proposal)
      )
    : [];
}
async function loadAdminStats(
  adminKey = state.adminKey
) {
  const response = await fetch(
    "/api/admin/stats",
    {
      headers: {
        Accept: "application/json",
        "X-Admin-Key": adminKey
      }
    }
  );

  const result = await readJson(response);

  if (!response.ok) {
    throw new Error(
      result.error ||
        "Učitavanje analitike nije uspjelo."
    );
  }

  state.adminStats = result;
}
function renderAll() {
  renderStats();
  renderPublicProposals();
  renderAdmin();
}

function renderStats() {
  const approved = state.proposals.filter(
    proposal =>
      proposal.status === "approved"
  );

  const supports = approved.reduce(
    (sum, proposal) =>
      sum + proposal.support,
    0
  );

  const categories = new Set(
    approved.map(
      proposal => proposal.category
    )
  );

  el.approvedCount.textContent =
    approved.length.toLocaleString("hr-HR");

  el.supportCount.textContent =
    supports.toLocaleString("hr-HR");

  el.categoryCount.textContent =
    categories.size.toLocaleString("hr-HR");
}

function renderPublicProposals() {
  const visible = state.proposals
    .filter(
      proposal =>
        proposal.status === "approved"
    )
    .filter(proposal => {
      const searchableText =
        `${proposal.text} ${proposal.description}`
          .toLocaleLowerCase("hr");

      const searchMatch =
        !state.search ||
        searchableText.includes(
          state.search
        );

      const categoryMatch =
        state.category === "all" ||
        proposal.category ===
          state.category;

      return (
        searchMatch &&
        categoryMatch
      );
    });

  visible.sort((a, b) => {
    if (state.sort === "support") {
      return b.support - a.support;
    }

    if (state.sort === "oldest") {
      return (
        new Date(a.createdAt) -
        new Date(b.createdAt)
      );
    }

    return (
      new Date(b.createdAt) -
      new Date(a.createdAt)
    );
  });

  if (!visible.length) {
    el.proposalList.innerHTML =
      '<div class="empty">Nema prijedloga koji odgovaraju odabranim kriterijima.</div>';

    return;
  }

  const supported = loadSupported();

  el.proposalList.innerHTML = visible
    .map(proposal => {
      const alreadySupported =
        supported.includes(proposal.id);

      return `
        <article class="proposal-card">
          <div class="proposal-top">
            <div
              class="proposal-icon"
              aria-hidden="true"
            >
              ${escapeHtml(
                categoryIcons[
                  proposal.category
                ] || "💬"
              )}
            </div>

            <div>
              <h3>
                …${escapeHtml(
                  proposal.text
                )}
              </h3>

              <div class="meta">
                <span class="chip">
                  ${escapeHtml(
                    proposal.category
                  )}
                </span>

                <span>
                  ${formatDate(
                    proposal.createdAt
                  )}
                </span>
              </div>
            </div>
          </div>

          <p class="proposal-description">
            ${escapeHtml(
              proposal.description
            )}
          </p>

          <div class="proposal-actions">
            <span class="support-count">
              🤝 ${proposal.support.toLocaleString(
                "hr-HR"
              )} podrški
            </span>

            <button
              class="button button-outline"
              type="button"
              data-support-id="${proposal.id}"
              ${
                alreadySupported
                  ? "disabled"
                  : ""
              }
            >
              ${
                alreadySupported
                  ? "Podržano ✓"
                  : "Podrži"
              }
            </button>
          </div>
        </article>
      `;
    })
    .join("");

  el.proposalList
    .querySelectorAll(
      "[data-support-id]"
    )
    .forEach(button => {
      button.addEventListener(
        "click",
        () => {
          supportProposal(
            button.dataset.supportId
          );
        }
      );
    });
}

async function supportProposal(id) {
  const proposalId = String(id);
  const supported = loadSupported();

  if (supported.includes(proposalId)) {
    toast(
      "Ovaj prijedlog već si podržao u ovom pregledniku.",
      "error"
    );
    return;
  }

  const proposal = state.proposals.find(
    item => item.id === proposalId
  );

  if (
    !proposal ||
    proposal.status !== "approved"
  ) {
    toast(
      "Prijedlog nije dostupan.",
      "error"
    );
    return;
  }

  const button =
    el.proposalList.querySelector(
      `[data-support-id="${proposalId}"]`
    );

  try {
    if (button) {
      button.disabled = true;
    }

    const response = await fetch(
      `/api/proposals/${encodeURIComponent(
        proposalId
      )}/support`,
      {
        method: "POST",
        headers: {
          Accept: "application/json"
        }
      }
    );

    const result = await readJson(response);

    if (!response.ok) {
      throw new Error(
        result.error ||
          "Podršku nije moguće spremiti."
      );
    }

    proposal.support = Number(
      result.support || 0
    );

    supported.push(proposalId);

    localStorage.setItem(
      SUPPORT_KEY,
      JSON.stringify(supported)
    );

    renderStats();
    renderPublicProposals();

    toast("Hvala na podršci!");
  } catch (error) {
    console.error(error);

    if (button) {
      button.disabled = false;
    }

    toast(
      error.message ||
        "Podršku nije moguće spremiti.",
      "error"
    );
  }
}
function renderAdminAnalytics() {
  const stats = state.adminStats;

  if (!stats) {
    return;
  }

  const formatNumber = value =>
    Number(value || 0).toLocaleString("hr-HR");

  const formatDecimal = value =>
    Number(value || 0).toLocaleString(
      "hr-HR",
      {
        minimumFractionDigits: 1,
        maximumFractionDigits: 1
      }
    );

  const formatPercent = value =>
    `${formatDecimal(value)} %`;

  el.adminVisitors.textContent =
    formatNumber(stats.uniqueVisitors);

  el.adminTotal.textContent =
    formatNumber(stats.totalProposals);

  el.adminPending.textContent =
    formatNumber(stats.pendingProposals);

  el.adminApproved.textContent =
    formatNumber(stats.approvedProposals);

  el.adminRejected.textContent =
    formatNumber(stats.rejectedProposals);

  el.adminSupports.textContent =
    formatNumber(stats.totalSupports);

    el.adminConversion.textContent =
    formatDecimal(
      stats.proposalsPer100Visitors
    );

  el.adminApprovalRate.textContent =
    formatPercent(stats.approvalRate);

  if (
    stats.averageModerationHours === null ||
    stats.averageModerationHours === undefined
  ) {
    el.adminModerationTime.textContent = "—";
  } else {
    const hours = Number(
      stats.averageModerationHours
    );

    el.adminModerationTime.textContent =
      hours < 24
        ? `${hours.toLocaleString(
            "hr-HR",
            {
              maximumFractionDigits: 1
            }
          )} h`
        : `${(hours / 24).toLocaleString(
            "hr-HR",
            {
              maximumFractionDigits: 1
            }
          )} dana`;
  }

  const categories = Array.isArray(
    stats.byCategory
  )
    ? stats.byCategory
    : [];

  if (!categories.length) {
    el.adminCategoryStats.innerHTML =
      '<p class="empty">Još nema podataka po kategorijama.</p>';

    return;
  }

  el.adminCategoryStats.innerHTML =
    categories
      .map(category => {
        return `
          <div class="admin-category-row">
            <strong>${escapeHtml(
              category.category ||
                "Bez kategorije"
            )}</strong>

            <div class="admin-category-metrics">
              <span>
                <strong>${formatNumber(
                  category.total
                )}</strong>
                ukupno
              </span>

              <span>
                <strong>${formatNumber(
                  category.approved
                )}</strong>
                odobreno
              </span>

              <span>
                <strong>${formatNumber(
                  category.supports
                )}</strong>
                podrški
              </span>
            </div>
          </div>
        `;
      })
      .join("");
}
function renderAdmin() {
  const list = state.proposals.filter(
    proposal => {
      return (
        state.adminStatus === "all" ||
        proposal.status ===
          state.adminStatus
      );
    }
  );

  el.adminTotal.textContent =
    state.proposals.length;

  el.adminPending.textContent =
    state.proposals.filter(
      proposal =>
        proposal.status === "pending"
    ).length;

  el.adminApproved.textContent =
    state.proposals.filter(
      proposal =>
        proposal.status === "approved"
    ).length;

    renderAdminAnalytics();

  if (!list.length) {
    el.adminList.innerHTML =
      '<div class="empty">Nema prijedloga u ovom statusu.</div>';

    return;
  }

  el.adminList.innerHTML = list
    .map(
      proposal => `
        <article class="admin-item">
          <div>
            <h4>
              …${escapeHtml(
                proposal.text
              )}
            </h4>

            <p>
              ${escapeHtml(
                proposal.description
              )}
            </p>

            <p style="margin-top:8px">
              <strong>
                ${escapeHtml(
                  proposal.category
                )}
              </strong>

              · ${formatDate(
                proposal.createdAt
              )}

              · ${proposal.support} podrški
            </p>

            <span class="status ${proposal.status}">
              ${statusLabel(
                proposal.status
              )}
            </span>
          </div>

          <div class="admin-actions">
            ${
              proposal.status !== "approved"
                ? `
                  <button
                    class="button button-soft"
                    data-action="approve"
                    data-id="${proposal.id}"
                  >
                    Odobri
                  </button>
                `
                : ""
            }

            ${
              proposal.status !== "rejected"
                ? `
                  <button
                    class="button button-outline"
                    data-action="reject"
                    data-id="${proposal.id}"
                  >
                    Odbij
                  </button>
                `
                : ""
            }

            <button
              class="button button-danger"
              data-action="delete"
              data-id="${proposal.id}"
            >
              Izbriši
            </button>
          </div>
        </article>
      `
    )
    .join("");

  el.adminList
    .querySelectorAll("[data-action]")
    .forEach(button => {
      button.addEventListener(
        "click",
        () => {
          adminAction(
            button.dataset.action,
            button.dataset.id
          );
        }
      );
    });
}

async function adminAction(action, id) {
  if (!state.adminKey) {
    return;
  }

  const statusByAction = {
    approve: "approved",
    reject: "rejected"
  };

  const isDelete =
    action === "delete";

  const status =
    statusByAction[action];

  if (!isDelete && !status) {
    return;
  }

  if (
    isDelete &&
    !confirm(
      "Trajno izbrisati ovaj prijedlog? Ovu radnju nije moguće poništiti."
    )
  ) {
    return;
  }

  const options = {
    method: isDelete
      ? "DELETE"
      : "PATCH",

    headers: {
      Accept: "application/json",
      "X-Admin-Key":
        state.adminKey
    }
  };

  if (!isDelete) {
    options.headers[
      "Content-Type"
    ] = "application/json";

    options.body =
      JSON.stringify({ status });
  }

  try {
    const response = await fetch(
      `/api/admin/proposals/${encodeURIComponent(
        id
      )}`,
      options
    );

    const result =
      await readJson(response);

    if (!response.ok) {
      throw new Error(
        result.error ||
          (
            isDelete
              ? "Brisanje prijedloga nije uspjelo."
              : "Promjena statusa nije uspjela."
          )
      );
    }

        await Promise.all([
      loadAdminProposals(),
      loadAdminStats()
    ]);
    renderAll();

    if (isDelete) {
      toast("Prijedlog je izbrisan.");
    } else {
      toast(
        status === "approved"
          ? "Prijedlog je odobren."
          : "Prijedlog je odbijen."
      );
    }
  } catch (error) {
    console.error(error);

    toast(
      error.message ||
        "Administratorska radnja nije uspjela.",
      "error"
    );
  }
}

function setPublicLoadingState() {
  el.proposalList.innerHTML =
    '<div class="empty">Učitavanje prijedloga…</div>';
}

function normalizeProposal(
  proposal,
  defaultStatus = "pending"
) {
  return {
    id: String(proposal.id),
    text: String(proposal.text || ""),
    description: String(
      proposal.description || ""
    ),
    category: String(
      proposal.category || "Ostalo"
    ),
    status: String(
      proposal.status || defaultStatus
    ),
    support: Number(
      proposal.support || 0
    ),
    createdAt:
      proposal.createdAt ||
      new Date().toISOString(),
    moderatedAt:
      proposal.moderatedAt || null
  };
}

function populateCategoryFilter() {
  el.categoryFilter.innerHTML =
    '<option value="all">Sve kategorije</option>' +
    Object.keys(categoryIcons)
      .map(
        category => `
          <option value="${escapeHtml(category)}">
            ${escapeHtml(category)}
          </option>
        `
      )
      .join("");
}

function loadSupported() {
  try {
    const stored =
      localStorage.getItem(SUPPORT_KEY);

    const parsed = stored
      ? JSON.parse(stored)
      : [];

    return Array.isArray(parsed)
      ? parsed.map(String)
      : [];
  } catch {
    return [];
  }
}
function exportCsv() {
  if (!state.proposals.length) {
    toast(
      "Nema prijedloga za CSV izvoz.",
      "error"
    );

    return;
  }

  const headers = [
    "ID",
    "Prijedlog",
    "Obrazloženje",
    "Kategorija",
    "Status",
    "Broj podrški",
    "Kreirano",
    "Moderirano"
  ];
    const rows = state.proposals.map(
    proposal => [
      proposal.id,
      proposal.text,
      proposal.description,
      proposal.category,
      statusLabel(proposal.status),
      proposal.support,
      proposal.createdAt,
      proposal.moderatedAt || ""
    ]
  );
    const csvRows = [
    headers,
    ...rows
  ].map(row =>
    row
      .map(escapeCsvCell)
      .join(",")
  );

  const csvContent =
    csvRows.join("\r\n");

  const utf8Content =
    new TextEncoder().encode(csvContent);

  const csvBytes = new Uint8Array(
    utf8Content.length + 3
  );

  csvBytes.set(
    [0xef, 0xbb, 0xbf],
    0
  );

  csvBytes.set(
    utf8Content,
    3
  );

  const blob = new Blob(
    [csvBytes],
    {
      type: "text/csv;charset=utf-8"
    }
  );

  const url =
    URL.createObjectURL(blob);

  const link =
    document.createElement("a");

  link.href = url;
  link.download =
    `zelim-dugo-selo-prijedlozi-${new Date()
      .toISOString()
      .slice(0, 10)}.csv`;

  document.body.appendChild(link);
  link.click();
  link.remove();

  URL.revokeObjectURL(url);

  toast(
    "CSV izvoz je pripremljen."
  );
}


function escapeCsvCell(value) {
  let text = String(
    value ?? ""
  )
    .replace(/\r\n/g, "\n")
    .replace(/\r/g, "\n");

  if (/^[\t\n ]*[=+\-@]/.test(text)) {
    text = "'" + text;
  }

  return `"${text.replace(/"/g, '""')}"`;
}
function exportJson() {
  const blob = new Blob(
    [
      JSON.stringify(
        state.proposals,
        null,
        2
      )
    ],
    {
      type: "application/json"
    }
  );

  const url =
    URL.createObjectURL(blob);

  const link =
    document.createElement("a");

  link.href = url;

  link.download =
    `zelim-dugo-selo-${new Date()
      .toISOString()
      .slice(0, 10)}.json`;

  link.click();

  URL.revokeObjectURL(url);

  toast(
    "JSON izvoz je pripremljen."
  );
}

function statusLabel(status) {
  return {
    pending: "Na čekanju",
    approved: "Odobreno",
    rejected: "Odbijeno"
  }[status] || status;
}

function formatDate(value) {
  const date = new Date(value);

  if (
    Number.isNaN(date.getTime())
  ) {
    return "—";
  }

  return new Intl.DateTimeFormat(
    "hr-HR",
    {
      day: "2-digit",
      month: "2-digit",
      year: "numeric"
    }
  ).format(date);
}

async function readJson(response) {
  const contentType =
    response.headers.get(
      "content-type"
    ) || "";

  if (
    !contentType.includes(
      "application/json"
    )
  ) {
    return {};
  }

  return response.json();
}

function toast(
  message,
  type = "success"
) {
  const item =
    document.createElement("div");

  item.className =
    `toast ${
      type === "error"
        ? "error"
        : ""
    }`;

  item.textContent = message;

  el.toastWrap.append(item);

  setTimeout(
    () => item.remove(),
    3200
  );
}

function escapeHtml(value) {
  return String(value)
    .replaceAll("&", "&amp;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;")
    .replaceAll('"', "&quot;")
    .replaceAll("'", "&#039;");
}