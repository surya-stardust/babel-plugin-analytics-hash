const path = require("path");
const fs = require("fs");
const { computeElementHash, getElementType, getComponentAncestry } = require("./hash");

const DEFAULT_OPTIONS = {
  attributeName: "data-analytics-id",
  hashLength: 10,
  configPath: "./analytics-tags.json",
  manifestPath: "./analytics-manifest.json",
  ignoreElements: [
    "html", "head", "meta", "link", "script", "style",
    "noscript", "title", "base", "br", "hr",
    "col", "colgroup", "thead", "tbody", "tfoot", "tr",
    "Fragment",
  ],
  onlyElements: [],
  includeFiles: [],
  excludeFiles: ["node_modules", "\\.test\\.", "\\.spec\\.", "__tests__"],
  excludeComponents: [],
  onlyInsideComponents: [],
  skipIfHasAttribute: "",
  enabled: true,
};

/** Read and parse the analytics config file. Returns {} on any failure. */
function loadConfig(configPath) {
  try {
    const resolved = path.resolve(configPath);
    if (fs.existsSync(resolved)) {
      return JSON.parse(fs.readFileSync(resolved, "utf8"));
    }
  } catch (err) {
    console.warn(`[analytics-hash] Could not load config from ${configPath}: ${err.message}`);
  }
  return {};
}

/** Check file path against include/exclude regex patterns. */
function shouldProcessFile(filePath, options) {
  if (!filePath) return false;
  for (const pattern of options.excludeFiles) {
    if (new RegExp(pattern).test(filePath)) return false;
  }
  if (options.includeFiles.length > 0) {
    return options.includeFiles.some((p) => new RegExp(p).test(filePath));
  }
  return true;
}

/** Apply element-level and component-level filters. */
function shouldTagElement(elementType, ancestry, options) {
  if (options.ignoreElements.includes(elementType)) return false;
  if (options.onlyElements.length > 0 && !options.onlyElements.includes(elementType)) return false;
  if (options.excludeComponents.length > 0 && ancestry.some((c) => options.excludeComponents.includes(c))) return false;
  if (options.onlyInsideComponents.length > 0 && !ancestry.some((c) => options.onlyInsideComponents.includes(c))) return false;
  return true;
}

/** Check whether a JSX node already has a given attribute. */
function hasAttribute(node, attrName) {
  return (node.openingElement?.attributes || []).some(
    (a) => a.type === "JSXAttribute" && a.name?.name === attrName
  );
}

module.exports = function analyticsHashPlugin({ types: t }) {
  const manifest = {};
  const hashToPath = {};
  const configHits = new Set();

  let config = {};
  let options = {};
  let configLoaded = false;

  return {
    name: "analytics-hash",

    visitor: {
      Program: {
        enter(_programPath, state) {
          options = { ...DEFAULT_OPTIONS, ...(state.opts || {}) };
          if (!options.enabled) return;

          if (!configLoaded) {
            config = loadConfig(options.configPath);
            configLoaded = true;
          }

          const filePath = state.filename || state.file?.opts?.filename || "";
          state._analyticsHashSkip = !shouldProcessFile(filePath, options);
          state._analyticsHashFile = filePath;
        },

        exit(_programPath, _state) {
          if (!options.enabled) return;

          try {
            const content = {
              _generated: new Date().toISOString(),
              _totalElements: Object.keys(manifest).length,
              _configEntries: Object.keys(config).length,
              _configHits: configHits.size,
              _unusedConfigEntries: Object.keys(config).filter((h) => !configHits.has(h)),
              elements: manifest,
            };
            fs.writeFileSync(path.resolve(options.manifestPath), JSON.stringify(content, null, 2), "utf8");
          } catch (err) {
            console.warn(`[analytics-hash] Could not write manifest: ${err.message}`);
          }
        },
      },

      JSXElement(jsxPath, state) {
        if (!options.enabled || state._analyticsHashSkip) return;

        const node = jsxPath.node;
        const elementType = getElementType(node.openingElement);

        if (hasAttribute(node, options.attributeName)) return;
        if (options.skipIfHasAttribute && hasAttribute(node, options.skipIfHasAttribute)) return;

        const ancestry = getComponentAncestry(jsxPath);
        if (!shouldTagElement(elementType, ancestry, options)) return;

        const filePath = state._analyticsHashFile || "";
        const cwd = state.cwd || process.cwd();
        const relativePath = filePath ? path.relative(cwd, filePath).replace(/\\/g, "/") : "unknown";

        const { hash, structuralPath } = computeElementHash(jsxPath, relativePath, options.hashLength);

        // Warn on hash collisions
        if (hashToPath[hash] && hashToPath[hash] !== structuralPath) {
          console.warn(
            `[analytics-hash] Hash collision: ${hash}\n` +
            `  ${hashToPath[hash]}\n` +
            `  ${structuralPath}\n` +
            `  Consider increasing hashLength (currently ${options.hashLength})`
          );
        }
        hashToPath[hash] = structuralPath;
        manifest[hash] = structuralPath;

        // Inject data-analytics-id
        node.openingElement.attributes.push(
          t.jsxAttribute(t.jsxIdentifier(options.attributeName), t.stringLiteral(hash))
        );

        // Inject any config-driven attributes for this hash
        if (config[hash]) {
          configHits.add(hash);
          for (const [attr, value] of Object.entries(config[hash])) {
            if (!hasAttribute(node, attr)) {
              node.openingElement.attributes.push(
                t.jsxAttribute(t.jsxIdentifier(attr), t.stringLiteral(String(value)))
              );
            }
          }
        }
      },
    },
  };
};

module.exports.DEFAULT_OPTIONS = DEFAULT_OPTIONS;
