(function () {
  function hashFromHref(href) {
    if (!href) return "";
    var hash = href.indexOf("#");
    if (hash === -1) return "";
    var raw = href.slice(hash + 1);
    try {
      return decodeURIComponent(raw);
    } catch (err) {
      return raw;
    }
  }

  function initPostTocScrollSpy(layout, contentRoot) {
    var navs = layout.querySelectorAll("nav.toc");
    if (!navs.length || !contentRoot) return;

    var sections = [];
    var seen = Object.create(null);
    navs[0].querySelectorAll("a[href]").forEach(function (link) {
      var id = hashFromHref(link.getAttribute("href"));
      if (!id || seen[id]) return;
      var heading = document.getElementById(id);
      if (!heading || !contentRoot.contains(heading)) return;
      seen[id] = true;
      sections.push({ id: id, heading: heading, link: link });
    });
    if (!sections.length) return;

    function setActive(id) {
      navs.forEach(function (nav) {
        nav.querySelectorAll("a[href]").forEach(function (link) {
          var li = link.closest("li");
          if (!li) return;
          var linkId = hashFromHref(link.getAttribute("href"));
          var isActive = linkId === id;
          li.classList.toggle("active", isActive);
          if (isActive) {
            link.setAttribute("aria-current", "location");
          } else {
            link.removeAttribute("aria-current");
          }
        });
      });
    }

    function sortSectionsByDocumentOrder() {
      sections.sort(function (a, b) {
        var pos = a.heading.compareDocumentPosition(b.heading);
        if (pos & Node.DOCUMENT_POSITION_FOLLOWING) return -1;
        if (pos & Node.DOCUMENT_POSITION_PRECEDING) return 1;
        return 0;
      });
    }

    sortSectionsByDocumentOrder();

    // Line from viewport top: last heading at or above this line is active (top → bottom).
    var activateOffset = 88;
    var activeId = sections[0].id;
    var ticking = false;

    function pickActiveId() {
      var line = window.scrollY + activateOffset;
      var current = sections[0];
      for (var i = 0; i < sections.length; i++) {
        var top =
          sections[i].heading.getBoundingClientRect().top + window.scrollY;
        if (top <= line + 0.5) {
          current = sections[i];
        } else {
          break;
        }
      }
      return current.id;
    }

    function updateSpy() {
      var id = pickActiveId();
      if (id !== activeId) {
        activeId = id;
        setActive(activeId);
      }
    }

    function onScrollOrResize() {
      if (ticking) return;
      ticking = true;
      requestAnimationFrame(function () {
        ticking = false;
        sortSectionsByDocumentOrder();
        updateSpy();
      });
    }

    window.addEventListener("scroll", onScrollOrResize, { passive: true });
    window.addEventListener("resize", onScrollOrResize);
    updateSpy();
  }

  function setupPostToc(aside) {
    var menu = aside.querySelector(".toc__menu");
    if (!menu || !menu.querySelector("li")) {
      aside.hidden = true;
      var layoutEmpty = aside.closest(".post-reading-layout");
      if (layoutEmpty) {
        layoutEmpty.classList.add("post-reading-layout--no-toc");
      }
      return;
    }

    var layout = aside.closest(".post-reading-layout");
    if (!layout) return;
    if (layout.dataset.tocInit === "1") return;
    layout.dataset.tocInit = "1";

    var main = layout.querySelector(".post-reading-main");
    if (!main) return;

    var titleEl = aside.querySelector(".post-toc__title");
    var label = titleEl ? titleEl.textContent.trim() : "On this page";

    if (!main.querySelector(".post-toc-mobile")) {
      var mobile = document.createElement("details");
      mobile.className = "post-toc-mobile";
      var summary = document.createElement("summary");
      summary.textContent = label;
      mobile.appendChild(summary);

      var navMobile = document.createElement("nav");
      navMobile.className = "toc";
      navMobile.setAttribute("aria-label", label);
      navMobile.appendChild(menu.cloneNode(true));
      mobile.appendChild(navMobile);

      navMobile.addEventListener("click", function (e) {
        var link = e.target.closest("a[href]");
        if (link && hashFromHref(link.getAttribute("href"))) {
          mobile.removeAttribute("open");
        }
      });

      main.insertBefore(mobile, main.firstChild);
    }

    var collapseBtn = layout.querySelector(".post-toc__collapse");
    var expandBtn = layout.querySelector(".post-toc__expand");
    var panel = layout.querySelector(".post-toc__panel");
    var storageKey = "postTocCollapsed";
    var desktop = window.matchMedia("(min-width: 1100px)");

    function setCollapsed(collapsed) {
      layout.classList.toggle("post-reading-layout--toc-collapsed", collapsed);
      if (panel) {
        panel.setAttribute("aria-hidden", collapsed ? "true" : "false");
      }
      if (collapseBtn) {
        collapseBtn.setAttribute("aria-expanded", collapsed ? "false" : "true");
      }
      if (expandBtn) {
        expandBtn.tabIndex = collapsed ? 0 : -1;
      }
    }

    if (collapseBtn && expandBtn) {
      try {
        if (desktop.matches && localStorage.getItem(storageKey) === "1") {
          setCollapsed(true);
        }
      } catch (err) {}

      collapseBtn.addEventListener("click", function () {
        setCollapsed(true);
        try {
          localStorage.setItem(storageKey, "1");
        } catch (err) {}
      });

      expandBtn.addEventListener("click", function () {
        setCollapsed(false);
        try {
          localStorage.removeItem(storageKey);
        } catch (err) {}
      });

      desktop.addEventListener("change", function () {
        if (!desktop.matches) {
          layout.classList.remove("post-reading-layout--toc-collapsed");
        }
      });
    }

    initPostTocScrollSpy(layout, main);
  }

  document.querySelectorAll(".post-toc").forEach(setupPostToc);

  var blocks = document.querySelectorAll(".page__content pre code");
  if (!blocks.length) return;

  blocks.forEach(function (block) {
    addCopyButton(block);
  });

  function isMermaidBlock(block) {
    if (block.className && block.className.indexOf("language-mermaid") !== -1) {
      return true;
    }
    var host = hostFor(block);
    return !!(
      host &&
      host.className &&
      host.className.indexOf("language-mermaid") !== -1
    );
  }

  var mermaidBlocks = [];
  var plainBlocks = [];
  blocks.forEach(function (block) {
    if (isMermaidBlock(block)) {
      mermaidBlocks.push(block);
      return;
    }
    if (block.querySelector("span")) return;
    plainBlocks.push(block);
  });

  if (mermaidBlocks.length) loadMermaid(mermaidBlocks);
  if (plainBlocks.length) loadHighlighter(plainBlocks);

  function hostFor(block) {
    return (
      block.closest(".highlighter-rouge, figure.highlight") || block.parentElement
    );
  }

  function addCopyButton(block) {
    var host = hostFor(block);
    if (!host || host.querySelector(".code-copy")) return;
    host.classList.add("code-block");
    var button = document.createElement("button");
    button.type = "button";
    button.className = "code-copy";
    button.textContent = "Copy";
    button.addEventListener("click", function () {
      var text = block.textContent || "";
      var done = function () {
        button.textContent = "Copied";
        window.setTimeout(function () {
          button.textContent = "Copy";
        }, 1400);
      };
      if (navigator.clipboard && navigator.clipboard.writeText) {
        navigator.clipboard.writeText(text).then(done, function () {
          fallbackCopy(text);
          done();
        });
      } else {
        fallbackCopy(text);
        done();
      }
    });
    host.appendChild(button);
  }

  function fallbackCopy(text) {
    var area = document.createElement("textarea");
    area.value = text;
    area.setAttribute("readonly", "");
    area.style.position = "fixed";
    area.style.left = "-9999px";
    document.body.appendChild(area);
    area.select();
    try {
      document.execCommand("copy");
    } catch (err) {}
    document.body.removeChild(area);
  }

  function looksLikeDiagram(text) {
    if (/[┌┐└┘├┤┬┴│╭╮╯╰]/.test(text)) return true;
    var lines = text.split("\n").filter(function (line) {
      return line.trim().length > 0;
    });
    if (lines.length < 3) return false;
    var structural = lines.filter(function (line) {
      return /^[\s|+\-*=./\\<>^v:_]*$/.test(line);
    }).length;
    return structural / lines.length > 0.55;
  }

  function markPlain(block) {
    var host = hostFor(block);
    if (host) host.classList.add("code-block--plain");
  }

  function loadHighlighter(targets) {
    var script = document.createElement("script");
    script.src =
      "https://cdnjs.cloudflare.com/ajax/libs/highlight.js/11.9.0/highlight.min.js";
    script.onload = function () {
      var langs = [
        "python",
        "javascript",
        "typescript",
        "bash",
        "shell",
        "json",
        "yaml",
        "cpp",
        "java",
        "go",
        "sql",
        "css",
        "xml",
        "markdown",
        "ruby",
      ].filter(function (name) {
        return window.hljs.getLanguage(name);
      });
      targets.forEach(function (block) {
        var text = block.textContent || "";
        if (looksLikeDiagram(text)) {
          markPlain(block);
          return;
        }
        var result = window.hljs.highlightAuto(text, langs);
        if (!result.language || result.relevance < 6) {
          markPlain(block);
          return;
        }
        block.innerHTML = result.value;
        block.classList.add("hljs");
      });
    };
    document.head.appendChild(script);
  }

  function loadMermaid(targets) {
    var script = document.createElement("script");
    script.src = "https://cdn.jsdelivr.net/npm/mermaid@11/dist/mermaid.min.js";
    script.onload = function () {
      window.mermaid.initialize({ startOnLoad: false, theme: "neutral" });
      targets.forEach(function (block) {
        var pre = block.parentElement;
        var holder = document.createElement("div");
        holder.className = "mermaid";
        holder.textContent = block.textContent || "";
        if (pre && pre.parentNode) pre.parentNode.replaceChild(holder, pre);
      });
      window.mermaid.run({ querySelector: ".page__content .mermaid" });
    };
    document.head.appendChild(script);
  }

  document.querySelectorAll(".page__content table").forEach(function (table) {
    if (table.closest(".highlight, .highlighter-rouge, .table-scroll")) return;
    var wrap = document.createElement("div");
    wrap.className = "table-scroll";
    table.parentNode.insertBefore(wrap, table);
    wrap.appendChild(table);
  });
})();