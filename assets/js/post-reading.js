(function () {
  var blocks = document.querySelectorAll(".page__content pre code");
  if (!blocks.length) return;

  blocks.forEach(function (block) {
    addCopyButton(block);
  });

  var mermaidBlocks = [];
  var plainBlocks = [];
  blocks.forEach(function (block) {
    if (block.className.indexOf("language-mermaid") !== -1) {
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
