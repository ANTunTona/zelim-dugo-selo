"use strict";

const supportInFlight = new Set();
let supportWidget = null;
let pendingSupport = null;
let supportToken = "";
let publicLoadState = "loading";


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
  adminProposals: [],
  search: "",
  category: "all",
  sort: "newest",
  adminStatus: "all",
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
  searchInput: document.querySelector("#searchInput"),
  categoryFilter: document.querySelector("#categoryFilter"),
  sortFilter: document.querySelector("#sortFilter"),
  adminLoginDialog: document.querySelector("#adminLoginDialog"),
  adminPanelDialog: document.querySelector("#adminPanelDialog"),
  adminLoginForm: document.querySelector("#adminLoginForm"),
  adminCode: document.querySelector("#adminCode"),
  adminList: document.querySelector("#adminList"),
  adminStatusFilter: document.querySelector("#adminStatusFilter"),
  adminTotal: document.querySelector("#adminTotal"),
  adminPending: document.querySelector("#adminPending"),
  adminApproved: document.querySelector("#adminApproved"),
  adminRejected: document.querySelector("#adminRejected"),
  adminSupports: document.querySelector("#adminSupports"),
  adminApprovalRate: document.querySelector("#adminApprovalRate"),
  adminModerationTime: document.querySelector("#adminModerationTime"),
  adminCategoryStats: document.querySelector("#adminCategoryStats"),
  toastWrap: document.querySelector("#toastWrap"),
  menuButton: document.querySelector("#menuButton"),
  navLinks: document.querySelector("#navLinks")
};

initialise();

async function initialise() {
  if (window.innerWidth < 380) document.querySelector(".cf-turnstile").dataset.size = "compact";
  populateCategoryFilter();
  bindEvents();

  document.querySelector("#currentYear").textContent =
    new Date().getFullYear();

  setPublicLoadingState();

  try {
    await loadPublicProposals();
    publicLoadState = "ready";
    renderAll();
  } catch (error) {
    console.error(error);

    publicLoadState = "error";
    renderPublicProposals();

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

  el.proposalForm.addEventListener("submit", handleProposalSubmit);
  document.querySelector("#clearFilters").addEventListener("click", clearFilters);
  document.querySelector("#confirmSupport").addEventListener("click", confirmSupport);
  document.querySelector("#supportDialog").addEventListener("close", closeSupport);
  el.adminPanelDialog.addEventListener("close", () => {
    state.adminKey = null;
    state.adminProposals = [];
    state.adminStats = null;
    el.adminList.replaceChildren();
    el.adminCategoryStats.replaceChildren();
    for (const field of [el.adminTotal, el.adminPending, el.adminApproved, el.adminRejected, el.adminSupports, el.adminApprovalRate, el.adminModerationTime]) {
      field.textContent = "—";
    }
  });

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
      closeMenu();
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
    const open = el.navLinks.classList.toggle("open");
    el.menuButton.setAttribute("aria-expanded", String(open));
    el.menuButton.setAttribute("aria-label", open ? "Zatvori izbornik" : "Otvori izbornik");
  });

  el.navLinks
    .querySelectorAll("a")
    .forEach(link => {
      link.addEventListener("click", () => {
        closeMenu();
      });
    });
}

function closeMenu() {
  el.navLinks.classList.remove("open");
  el.menuButton.setAttribute("aria-expanded", "false");
  el.menuButton.setAttribute("aria-label", "Otvori izbornik");
}

function clearFilters() {
  state.search = "";
  state.category = "all";
  state.sort = "newest";
  el.searchInput.value = "";
  el.categoryFilter.value = "all";
  el.sortFilter.value = "newest";
  renderPublicProposals();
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

  if (!Array.isArray(result)) throw new Error("Neispravan odgovor poslužitelja.");
  state.proposals = result.map(proposal => normalizeProposal(proposal, "approved"));
  publicLoadState = "ready";
}

async function handleProposalSubmit(event) {
  event.preventDefault();

  const feedback = document.querySelector("#formFeedback");
  feedback.hidden = true;
  const text = el.proposalText.value.trim().replace(/^(\.{3}|…)+/, "").trim();
  const category = el.proposalCategory.value;
  const description =
    el.proposalDescription.value.trim();

    const turnstileToken =
    el.proposalForm.querySelector(
      '[name="cf-turnstile-response"]'
    )?.value || "";

  if (el.website.value) {
    toast("Slanje nije uspjelo.", "error");
    return;
  }

  if (text.length < 12 || text.length > 300) {
    toast(
      "Prijedlog treba imati između 12 i 300 znakova.",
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
    if (!turnstileToken) {
    toast(
      "Pričekaj završetak sigurnosne provjere.",
      "error"
    );
    return;
  }

  const submitButton =
    el.proposalForm.querySelector(
      '[type="submit"]'
    );

  try {
    if (submitButton) {
      submitButton.disabled = true;
      submitButton.textContent = "Šaljem prijedlog…";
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
          description,
          turnstileToken,
          rulesAccepted: el.rulesAccepted.checked,
          website: el.website.value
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

    feedback.textContent = "Hvala! Prijedlog je zaprimljen i čeka pregled administratora.";
    feedback.classList.remove("error");
    feedback.hidden = false;
    toast("Prijedlog je zaprimljen.");
  } catch (error) {
    console.error(error);

    feedback.textContent = error.message || "Dogodila se pogreška pri slanju.";
    feedback.classList.add("error");
    feedback.hidden = false;
    toast(feedback.textContent, "error");
  } finally {
    if (window.turnstile) {
      try { window.turnstile.reset(); } catch { /* widget may not be ready */ }
    }

    if (submitButton) {
      submitButton.disabled = false;
      submitButton.textContent = "Pošalji prijedlog";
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

    if (!el.adminLoginDialog.open) {
      state.adminProposals = [];
      state.adminStats = null;
      return;
    }
    state.adminKey = adminKey;
    state.adminStatus =
      el.adminStatusFilter.value;

    el.adminLoginDialog.close();
    el.adminCode.value = "";

    renderAdmin();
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

  state.adminProposals = Array.isArray(result)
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
  if (state.adminKey) renderAdmin();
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
  const resultsCount = document.querySelector("#resultsCount");
  const clearButton = document.querySelector("#clearFilters");
  clearButton.hidden = !state.search && state.category === "all" && state.sort === "newest";
  if (publicLoadState === "loading") return;
  if (publicLoadState === "error") {
    resultsCount.textContent = "";
    el.proposalList.innerHTML = '<div class="empty"><p>Prijedloge trenutačno nije moguće učitati.</p><button class="button button-outline" id="retryLoad">Pokušaj ponovno</button></div>';
    document.querySelector("#retryLoad").addEventListener("click", async () => {
      publicLoadState = "loading";
      setPublicLoadingState();
      try { await loadPublicProposals(); renderAll(); }
      catch { publicLoadState = "error"; renderPublicProposals(); }
    });
    return;
  }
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

  resultsCount.textContent = `${visible.length} od ${state.proposals.length} prijedloga`;
  if (!visible.length) {
    el.proposalList.innerHTML = state.proposals.length
      ? '<div class="empty"><p>Nema prijedloga koji odgovaraju odabranim kriterijima.</p><button type="button" class="button button-outline" id="resetSearch">Prikaži sve</button></div>'
      : '<div class="empty"><p>Još nema objavljenih prijedloga. Tvoja ideja može biti prva!</p><a class="button button-outline" href="#proposalForm">Pošalji prijedlog</a></div>';
    document.querySelector("#resetSearch")?.addEventListener("click", clearFilters);
    return;
  }

  el.proposalList.innerHTML = visible
    .map(proposal => {
      const alreadySupported = proposal.supported;
      const isBusy = supportInFlight.has(proposal.id);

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
              data-support-id="${escapeHtml(proposal.id)}"
              ${
                alreadySupported || isBusy
                  ? "disabled"
                  : ""
              }
            >
              ${
                alreadySupported
                  ? "Podržano ✓"
                  : isBusy ? "Spremam…" : "Podrži"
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

async function supportProposal(id, token = "") {
  const proposal = state.proposals.find(item => item.id === String(id));
  if (!proposal || proposal.supported || supportInFlight.has(String(id))) return;
  if (pendingSupport && !token) return;
  const proposalId = String(id);
  supportInFlight.add(proposalId);
  renderPublicProposals();
  try {
    const response = await fetch(`/api/proposals/${encodeURIComponent(proposalId)}/support`, {
      method: "POST",
      headers: token ? { Accept: "application/json", "Content-Type": "application/json" } : { Accept: "application/json" },
      ...(token ? { body: JSON.stringify({ turnstileToken: token }) } : {})
    });
    const result = await readJson(response);
    if (response.status === 428 && result.code === "verification_required" && !token) {
      openSupport(proposalId);
      return;
    }
    if (!response.ok || !result.success || !result.supported) {
      throw new Error(result.error || "Podršku nije moguće spremiti.");
    }
    const current = state.proposals.find(item => item.id === proposalId);
    if (current) {
      current.support = Number(result.support || 0);
      current.supported = true;
    }
    if (token) document.querySelector("#supportDialog").close();
    renderStats();
    toast(result.alreadySupported ? "Ovaj prijedlog već je podržan." : "Hvala na podršci!");
  } catch (error) {
    if (token && pendingSupport) {
      document.querySelector("#supportFeedback").textContent = error.message;
      supportToken = "";
      document.querySelector("#confirmSupport").disabled = true;
      if (supportWidget !== null) window.turnstile?.reset(supportWidget);
    }
    toast(error.message || "Podršku nije moguće spremiti.", "error");
  } finally {
    supportInFlight.delete(proposalId);
    renderPublicProposals();
  }
}

function openSupport(id) {
  if (pendingSupport) return;
  pendingSupport = id;
  const dialog = document.querySelector("#supportDialog");
  const feedback = document.querySelector("#supportFeedback");
  const confirm = document.querySelector("#confirmSupport");
  confirm.disabled = true;
  feedback.textContent = "Učitavanje sigurnosne provjere…";
  dialog.showModal();
  if (!window.turnstile?.render) {
    feedback.textContent = "Sigurnosna provjera nije učitana. Zatvori ovaj prozor i pokušaj ponovno.";
    return;
  }
  try {
    supportWidget = window.turnstile.render("#supportTurnstile", {
      sitekey: document.querySelector(".cf-turnstile").dataset.sitekey,
      action: "proposal_support",
      size: window.innerWidth < 400 ? "compact" : "flexible",
      theme: "light",
      callback(token) {
        supportToken = token;
        feedback.textContent = "Sigurnosna provjera je dovršena.";
        confirm.disabled = false;
      },
      "expired-callback"() {
        supportToken = "";
        confirm.disabled = true;
        feedback.textContent = "Provjera je istekla. Pokušaj ponovno.";
      },
      "error-callback"() {
        supportToken = "";
        confirm.disabled = true;
        feedback.textContent = "Provjera nije uspjela. Pokušaj ponovno.";
      }
    });
  } catch {
    feedback.textContent = "Provjera trenutačno nije dostupna. Zatvori prozor i pokušaj ponovno.";
  }
}

async function confirmSupport() {
  if (!pendingSupport || !supportToken) return;
  document.querySelector("#confirmSupport").disabled = true;
  await supportProposal(pendingSupport, supportToken);
}

function closeSupport() {
  if (supportWidget !== null) window.turnstile?.remove(supportWidget);
  supportWidget = null;
  pendingSupport = null;
  supportToken = "";
  document.querySelector("#supportTurnstile").replaceChildren();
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
  const list = state.adminProposals.filter(
    proposal => {
      return (
        state.adminStatus === "all" ||
        proposal.status ===
          state.adminStatus
      );
    }
  );

  el.adminTotal.textContent =
    state.adminProposals.length;

  el.adminPending.textContent =
    state.adminProposals.filter(
      proposal =>
        proposal.status === "pending"
    ).length;

  el.adminApproved.textContent =
    state.adminProposals.filter(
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

            <span class="status ${escapeHtml(proposal.status)}">
              ${escapeHtml(statusLabel(proposal.status))}
            </span>
          </div>

          <div class="admin-actions">
            ${
              proposal.status !== "approved"
                ? `
                  <button
                    class="button button-soft"
                    data-action="approve"
                    data-id="${escapeHtml(proposal.id)}"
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
                    data-id="${escapeHtml(proposal.id)}"
                  >
                    Odbij
                  </button>
                `
                : ""
            }

            <button
              class="button button-danger"
              data-action="delete"
              data-id="${escapeHtml(proposal.id)}"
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
      loadAdminStats(),
      loadPublicProposals()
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
    support: Number(proposal.support || 0),
    supported: Boolean(proposal.supported),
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

function exportCsv() {
  if (!state.adminKey) return;
  if (!state.adminProposals.length) {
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
    const rows = state.adminProposals.map(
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

  if (/^[\t\n]/.test(text) || /^\s*[=+\-@＝＋－＠]/u.test(text)) {
    text = "'" + text;
  }

  return `"${text.replace(/"/g, '""')}"`;
}
function exportJson() {
  if (!state.adminKey) return;
  const blob = new Blob(
    [
      JSON.stringify(
        state.adminProposals,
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
