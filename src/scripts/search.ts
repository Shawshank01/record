export { };

declare global {
  interface Window {
    __MICHIFUMI_POSTS__?: PostItem[];
  }
}

interface PostItem {
  id: string;
  title?: string;
  description?: string;
  body?: string;
  tags?: string[];
}

const POSTS_PER_PAGE = 10;

const normalise = (text = ""): string => text.toString().toLowerCase();

const getPayload = (): PostItem[] => {
  const globalPayload = window.__MICHIFUMI_POSTS__;
  if (Array.isArray(globalPayload)) {
    return globalPayload;
  }

  const dataTag = document.getElementById("search-data");
  if (!dataTag) return [];

  try {
    const parsed = JSON.parse(dataTag.textContent || "[]");
    return Array.isArray(parsed) ? parsed : [];
  } catch {
    return [];
  }
};

const searchDocuments = (
  payload: PostItem[],
  query: string,
): PostItem[] | undefined => {
  const needle = normalise(query);
  if (!needle) return undefined;
  const terms = needle.split(/\s+/);

  return payload.filter((item) => {
    const title = normalise(item.title ?? "");
    const tags = Array.isArray(item.tags) ? item.tags : [];
    return (
      terms.every((term) => title.includes(term)) ||
      [item.description, item.body, ...tags].some((field) =>
        normalise(field ?? "").includes(needle),
      )
    );
  });
};

const initTagMenus = (): void => {
  const sidebars = document.querySelectorAll<HTMLElement>("[data-tag-sidebar]");
  sidebars.forEach((sidebar) => {
    const toggle = sidebar.querySelector<HTMLElement>("[data-tag-toggle]");
    const menu = sidebar.querySelector<HTMLElement>("[data-tag-menu]");

    if (!toggle || !menu || toggle.dataset.bound === "true") return;

    const setOpenState = (isOpen: boolean): void => {
      toggle.setAttribute("aria-expanded", isOpen ? "true" : "false");
      if (isOpen) {
        menu.classList.remove("hidden");
        menu.classList.add("flex");
      } else {
        menu.classList.remove("flex");
        menu.classList.add("hidden");
      }
    };

    toggle.addEventListener("click", () => {
      const isOpen = toggle.getAttribute("aria-expanded") === "true";
      setOpenState(!isOpen);
    });

    setOpenState(false);
    toggle.dataset.bound = "true";
  });
};

const initSearchRedirect = (searchInput: HTMLInputElement): void => {
  searchInput.placeholder = "Search… ↵";
  searchInput.addEventListener("keydown", (e: KeyboardEvent) => {
    if (e.key === "Enter") {
      const query = searchInput.value.trim();
      window.location.href = query ? `/?q=${encodeURIComponent(query)}` : "/";
    }
  });
  searchInput.dataset.searchBound = "true";
};

const initSearchFull = (
  searchInput: HTMLInputElement,
  postsGrid: HTMLElement,
): void => {
  // Read and consume query param
  const initialQuery = new URLSearchParams(window.location.search).get("q");
  if (initialQuery) {
    searchInput.value = initialQuery;
    window.history.replaceState({}, "", window.location.pathname);
  }

  const tagButtons = Array.from(
    document.querySelectorAll<HTMLElement>(".tag-filter"),
  );
  const indicator = document.getElementById("active-tag-indicator");
  const emptyState = document.getElementById("no-results");
  const heading = document.getElementById("latest-posts");
  const pagination = document.getElementById("post-pagination");
  const previousPage = pagination?.querySelector<HTMLButtonElement>(
    "[data-page-previous]",
  );
  const nextPage = pagination?.querySelector<HTMLButtonElement>("[data-page-next]");
  const pageStatus = pagination?.querySelector<HTMLElement>("[data-page-status]");
  const postCards = Array.from(
    postsGrid.querySelectorAll<HTMLElement>(".post-card"),
  );

  // Build label lookup from tag buttons
  const labelLookup = new Map<string, string>();
  tagButtons.forEach((btn) => {
    const key = btn.dataset.filterTag ?? "";
    if (key) labelLookup.set(key, btn.dataset.filterLabel ?? key);
  });
  labelLookup.set("all", "All");

  const payload = getPayload();

  // Pre-parse card tags once instead of on every filter pass
  const cardTagsCache = new Map<HTMLElement, string[]>();
  postCards.forEach((card) => {
    try {
      const tags = JSON.parse(card.dataset.tags || "[]");
      cardTagsCache.set(card, Array.isArray(tags) ? tags : []);
    } catch {
      cardTagsCache.set(card, []);
    }
  });

  const selectedTags = new Set<string>();
  let currentPage = 1;
  let matchingCards = postCards;

  const passesTag = (card: HTMLElement): boolean => {
    if (selectedTags.size === 0) return true;
    const tags = cardTagsCache.get(card) ?? [];
    return tags.some((t) => selectedTags.has(t));
  };

  const renderPage = (): void => {
    const pageCount = Math.ceil(matchingCards.length / POSTS_PER_PAGE);
    const firstIndex = (currentPage - 1) * POSTS_PER_PAGE;
    const visibleCards = new Set(
      matchingCards.slice(firstIndex, firstIndex + POSTS_PER_PAGE),
    );
    postCards.forEach((card) => {
      card.classList.toggle("hidden", !visibleCards.has(card));
    });

    emptyState?.classList.toggle("hidden", matchingCards.length !== 0);
    if (pagination) pagination.hidden = pageCount <= 1;
    if (previousPage) previousPage.disabled = currentPage === 1;
    if (nextPage) nextPage.disabled = currentPage >= pageCount;
    if (pageStatus) {
      pageStatus.textContent = pageCount > 1 ? `Page ${currentPage} of ${pageCount}` : "";
    }
  };

  const goToPage = (page: number): void => {
    currentPage = page;
    renderPage();
    heading?.focus({ preventScroll: true });
    heading?.scrollIntoView({ block: "start" });
  };

  const updateIndicator = (): void => {
    if (!indicator) return;
    if (selectedTags.size === 0) {
      indicator.classList.add("hidden");
      indicator.textContent = "";
    } else {
      indicator.classList.remove("hidden");
      const tagLabels = Array.from(selectedTags).map(
        (t) => `#${labelLookup.get(t) ?? t}`,
      );
      const prefix =
        selectedTags.size === 1 ? "Filtering by tag:" : "Filtering by tags:";
      indicator.textContent = `${prefix} ${tagLabels.join(", ")}`;
    }
  };

  const setActiveTagButtons = (): void => {
    tagButtons.forEach((btn) => {
      const tag = btn.dataset.filterTag ?? "";
      const isSelected =
        tag === "all" ? selectedTags.size === 0 : selectedTags.has(tag);
      btn.setAttribute("aria-pressed", isSelected ? "true" : "false");
    });
  };

  const applyFilters = (): void => {
    const matches = searchDocuments(payload, searchInput.value.trim());
    const matchIds = matches && new Set(matches.map(({ id }) => id));
    matchingCards = postCards.filter(
      (card) =>
        (!matchIds || matchIds.has(card.dataset.postId ?? "")) && passesTag(card),
    );
    currentPage = 1;
    renderPage();
  };

  // Wire up events
  searchInput.addEventListener("input", applyFilters);
  previousPage?.addEventListener("click", () => goToPage(currentPage - 1));
  nextPage?.addEventListener("click", () => goToPage(currentPage + 1));

  tagButtons.forEach((btn) => {
    btn.addEventListener("click", () => {
      const tag = btn.dataset.filterTag ?? "all";

      if (tag === "all") {
        selectedTags.clear();
      } else if (selectedTags.has(tag)) {
        selectedTags.delete(tag);
      } else {
        selectedTags.add(tag);
      }

      setActiveTagButtons();
      updateIndicator();
      applyFilters();
    });
  });

  // Initial render
  setActiveTagButtons();
  updateIndicator();
  applyFilters();

  searchInput.dataset.searchBound = "true";
};

const initSearch = (): void => {
  const searchInput = document.getElementById(
    "blog-search",
  ) as HTMLInputElement | null;
  if (!searchInput || searchInput.dataset.searchBound === "true") return;

  const postsGrid = document.getElementById("posts-grid");
  if (postsGrid) {
    initSearchFull(searchInput, postsGrid);
  } else {
    initSearchRedirect(searchInput);
  }
};

const ready = (): void => {
  initTagMenus();
  initSearch();
};

ready();
