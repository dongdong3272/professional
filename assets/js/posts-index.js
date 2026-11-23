(function () {
  var root = document.getElementById("posts-index");
  if (!root) return;

  var searchInput = document.getElementById("posts-filter-search");
  var advancedToggle = document.getElementById("posts-advanced-toggle");
  var advancedPanel = document.getElementById("posts-advanced-panel");
  var dateFrom = document.getElementById("posts-date-from");
  var dateTo = document.getElementById("posts-date-to");
  var sortSelect = document.getElementById("posts-filter-sort");
  var topicPick = document.getElementById("posts-topic-pick");
  var topicSelected = document.getElementById("posts-topic-selected");
  var clearBtn = document.getElementById("posts-advanced-clear");
  var countEl = document.getElementById("posts-filter-count");

  var cards = Array.prototype.slice.call(root.querySelectorAll(".post-card"));
  var lists = Array.prototype.slice.call(root.querySelectorAll(".post-card-list"));
  var monthHeadings = Array.prototype.slice.call(
    root.querySelectorAll(".posts-month-heading")
  );
  var yearSections = Array.prototype.slice.call(
    root.querySelectorAll(".posts-year-section")
  );

  var topicCatalog = [];
  try {
    var dataEl = document.getElementById("posts-topics-data");
    if (dataEl) topicCatalog = JSON.parse(dataEl.textContent || "[]");
  } catch (err) {
    topicCatalog = [];
  }

  var topicLabelById = Object.create(null);
  topicCatalog.forEach(function (t) {
    topicLabelById[t.id] = t.label || t.id;
  });

  var selectedTopics = [];
  var ADV_OPEN_KEY = "postsAdvancedOpen";

  function isAdvancedOpen() {
    return advancedPanel && !advancedPanel.hidden;
  }

  function setAdvancedOpen(open) {
    if (!advancedPanel || !advancedToggle) return;
    advancedPanel.hidden = !open;
    advancedToggle.setAttribute("aria-expanded", open ? "true" : "false");
    advancedToggle.textContent = open ? "Hide advanced search" : "Advanced search";
    try {
      if (open) localStorage.setItem(ADV_OPEN_KEY, "1");
      else localStorage.removeItem(ADV_OPEN_KEY);
    } catch (err) {}
    refresh();
  }

  function compareDateAttr(a, b, ascending) {
    var da = a.getAttribute("data-date") || "";
    var db = b.getAttribute("data-date") || "";
    if (da === db) return 0;
    if (ascending) return da < db ? -1 : 1;
    return da > db ? -1 : 1;
  }

  function applySortOrder() {
    var ascending = isAdvancedOpen() && sortSelect && sortSelect.value === "old";

    lists.forEach(function (list) {
      var listCards = Array.prototype.slice.call(list.querySelectorAll(".post-card"));
      listCards.sort(function (a, b) {
        return compareDateAttr(a, b, ascending);
      });
      listCards.forEach(function (card) {
        list.appendChild(card);
      });
    });

    yearSections.forEach(function (section) {
      var months = Array.prototype.slice.call(
        section.querySelectorAll(":scope > .posts-month-heading")
      );
      var monthKeys = months.map(function (h) {
        return h.getAttribute("data-month");
      });
      monthKeys.sort();
      if (!ascending) monthKeys.reverse();
      monthKeys.forEach(function (key) {
        var heading = section.querySelector(
          '.posts-month-heading[data-month="' + key + '"]'
        );
        var list = section.querySelector(
          '.post-card-list[data-month="' + key + '"]'
        );
        if (heading) section.appendChild(heading);
        if (list) section.appendChild(list);
      });
    });
  }

  function cardMatchesTopics(card) {
    if (!selectedTopics.length) return true;
    var raw = card.getAttribute("data-topics") || "";
    var topics = raw ? raw.split(",") : [];
    for (var i = 0; i < selectedTopics.length; i++) {
      if (topics.indexOf(selectedTopics[i]) !== -1) return true;
    }
    return false;
  }

  function cardMatchesDate(card) {
    if (!isAdvancedOpen()) return true;
    var d = card.getAttribute("data-date") || "";
    if (!d) return true;
    var from = dateFrom && dateFrom.value;
    var to = dateTo && dateTo.value;
    if (from && d < from) return false;
    if (to && d > to) return false;
    return true;
  }

  function renderTopicChips() {
    if (!topicSelected) return;
    topicSelected.innerHTML = "";
    selectedTopics.forEach(function (id) {
      var li = document.createElement("li");
      li.className = "posts-topic-picker__chip";
      var label = topicLabelById[id] || id;
      li.innerHTML =
        '<span>' +
        label +
        '</span><button type="button" class="posts-topic-picker__remove" data-topic="' +
        id +
        '" aria-label="Remove ' +
        label +
        '">×</button>';
      topicSelected.appendChild(li);
    });
    if (topicPick) {
      Array.prototype.forEach.call(topicPick.options, function (opt) {
        if (!opt.value) return;
        opt.disabled = selectedTopics.indexOf(opt.value) !== -1;
      });
    }
  }

  function addTopic(id) {
    if (!id || selectedTopics.indexOf(id) !== -1) return;
    selectedTopics.push(id);
    renderTopicChips();
    if (topicPick) topicPick.value = "";
    refresh();
  }

  function removeTopic(id) {
    var idx = selectedTopics.indexOf(id);
    if (idx === -1) return;
    selectedTopics.splice(idx, 1);
    renderTopicChips();
    refresh();
  }

  function applyFilters() {
    var q = (searchInput && searchInput.value || "").trim().toLowerCase();
    var useAdvanced = isAdvancedOpen();
    var visibleCount = 0;
    var filtering =
      q.length > 0 ||
      (useAdvanced &&
        ((dateFrom && dateFrom.value) ||
          (dateTo && dateTo.value) ||
          selectedTopics.length > 0));

    cards.forEach(function (card) {
      var matchSearch =
        !q ||
        (card.getAttribute("data-search") || "").indexOf(q) !== -1 ||
        (card.getAttribute("data-title") || "").indexOf(q) !== -1;
      var matchTopics = useAdvanced ? cardMatchesTopics(card) : true;
      var matchDate = cardMatchesDate(card);
      var show = matchSearch && matchTopics && matchDate;
      card.classList.toggle("is-filtered-out", !show);
      if (show) visibleCount += 1;
    });

    monthHeadings.forEach(function (heading) {
      var m = heading.getAttribute("data-month");
      var y = heading.getAttribute("data-year");
      var list = root.querySelector(
        '.post-card-list[data-month="' + m + '"][data-year="' + y + '"]'
      );
      var anyVisible =
        list && list.querySelector(".post-card:not(.is-filtered-out)");
      var hide = !anyVisible;
      heading.classList.toggle("is-empty", hide);
      heading.hidden = hide;
      if (list) list.hidden = hide;
    });

    yearSections.forEach(function (section) {
      var anyVisible = section.querySelector(
        ".post-card:not(.is-filtered-out)"
      );
      section.classList.toggle("is-empty", !anyVisible);
    });

    if (countEl) {
      if (filtering && useAdvanced) {
        countEl.textContent =
          "Showing " + visibleCount + " of " + cards.length + " posts";
        countEl.hidden = false;
      } else if (filtering && q) {
        countEl.textContent =
          visibleCount + " post" + (visibleCount === 1 ? "" : "s") + " match";
        countEl.hidden = false;
      } else {
        countEl.textContent = "";
        countEl.hidden = true;
      }
    }
  }

  function readUrlState() {
    var params = new URLSearchParams(window.location.search);
    if (params.get("q") && searchInput) searchInput.value = params.get("q");
    if (params.get("from") && dateFrom) dateFrom.value = params.get("from");
    if (params.get("to") && dateTo) dateTo.value = params.get("to");
    if (params.get("sort") && sortSelect) sortSelect.value = params.get("sort");
    var topics = params.get("topic");
    if (topics) {
      selectedTopics = topics.split(",").filter(Boolean).slice(0, 3);
      renderTopicChips();
    }
    if (params.get("adv") === "1") setAdvancedOpen(true);
  }

  function writeUrlState() {
    var params = new URLSearchParams();
    var q = searchInput && searchInput.value.trim();
    if (q) params.set("q", q);
    if (isAdvancedOpen()) {
      params.set("adv", "1");
      if (dateFrom && dateFrom.value) params.set("from", dateFrom.value);
      if (dateTo && dateTo.value) params.set("to", dateTo.value);
      if (sortSelect && sortSelect.value !== "new") {
        params.set("sort", sortSelect.value);
      }
      if (selectedTopics.length) params.set("topic", selectedTopics.join(","));
    }
    var qs = params.toString();
    var url = qs
      ? window.location.pathname + "?" + qs
      : window.location.pathname;
    window.history.replaceState(null, "", url);
  }

  function clearAdvanced() {
    if (dateFrom) dateFrom.value = "";
    if (dateTo) dateTo.value = "";
    if (sortSelect) sortSelect.value = "new";
    selectedTopics = [];
    renderTopicChips();
    refresh();
  }

  function refresh() {
    applySortOrder();
    applyFilters();
    writeUrlState();
  }

  renderTopicChips();

  try {
    if (
      !window.location.search &&
      localStorage.getItem(ADV_OPEN_KEY) === "1"
    ) {
      setAdvancedOpen(true);
    }
  } catch (err) {}

  readUrlState();
  if (
    window.location.search.indexOf("adv=1") !== -1 ||
    (dateFrom && dateFrom.value) ||
    (dateTo && dateTo.value) ||
    selectedTopics.length
  ) {
    setAdvancedOpen(true);
  }
  refresh();

  if (searchInput) searchInput.addEventListener("input", refresh);

  if (advancedToggle) {
    advancedToggle.addEventListener("click", function () {
      setAdvancedOpen(advancedPanel.hidden);
    });
  }

  [dateFrom, dateTo, sortSelect].forEach(function (el) {
    if (el) el.addEventListener("change", refresh);
  });

  if (topicPick) {
    topicPick.addEventListener("change", function () {
      if (topicPick.value) addTopic(topicPick.value);
    });
  }

  if (topicSelected) {
    topicSelected.addEventListener("click", function (e) {
      var btn = e.target.closest(".posts-topic-picker__remove");
      if (!btn) return;
      removeTopic(btn.getAttribute("data-topic"));
    });
  }

  if (clearBtn) {
    clearBtn.addEventListener("click", clearAdvanced);
  }

  window.addEventListener("popstate", function () {
    readUrlState();
    refresh();
  });
})();