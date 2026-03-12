const crypto = require("crypto");

// Props that form part of an element's structural identity.
// These are attributes that meaningfully distinguish elements
// and tend to stay stable across routine code changes.
const STABLE_PROPS = [
  "id",
  "name",
  "type",
  "role",
  "aria-label",
  "aria-labelledby",
  "htmlFor",
  "href",
  "action",
  "method",
  "placeholder",
  "alt",
  "title",
];

const SEMI_STABLE_PROPS = ["className", "data-testid"];

/**
 * Extract string-literal values of stable props from a JSX node.
 * Dynamic expressions are ignored — we only use values we can
 * guarantee are deterministic across builds.
 */
function extractStableProps(jsxNode) {
  const props = {};
  const attrs = jsxNode.openingElement?.attributes;
  if (!attrs) return props;

  for (const attr of attrs) {
    if (attr.type !== "JSXAttribute") continue;

    const name = attr.name?.name;
    if (!name) continue;
    if (!STABLE_PROPS.includes(name) && !SEMI_STABLE_PROPS.includes(name)) continue;

    if (attr.value?.type === "StringLiteral") {
      props[name] = attr.value.value;
    }
  }

  return props;
}

/** Resolve the tag name from a JSX opening element node. */
function getElementType(openingElement) {
  if (!openingElement?.name) return "unknown";

  const { name } = openingElement;

  // <div>, <Button>
  if (name.type === "JSXIdentifier") return name.name;

  // <Foo.Bar>
  if (name.type === "JSXMemberExpression") {
    const parts = [];
    let cur = name;
    while (cur.type === "JSXMemberExpression") {
      parts.unshift(cur.property.name);
      cur = cur.object;
    }
    parts.unshift(cur.name);
    return parts.join(".");
  }

  // <xml:tag>
  if (name.type === "JSXNamespacedName") {
    return `${name.namespace.name}:${name.name.name}`;
  }

  return "unknown";
}

/**
 * Compute 0-based nth-of-type index among sibling JSX elements.
 * Only counts preceding siblings of the same element type,
 * mirroring CSS :nth-of-type() behaviour.
 */
function computeSiblingIndex(path) {
  const children = path.parentPath?.node?.children;
  if (!children) return 0;

  const currentType = getElementType(path.node.openingElement);
  let index = 0;

  for (const child of children) {
    if (child === path.node) break;
    if (child.type === "JSXElement" && getElementType(child.openingElement) === currentType) {
      index++;
    }
  }

  return index;
}

/**
 * Walk up the AST to collect the component ancestry chain.
 *
 * Returns e.g. ["LoginPage", "LoginForm"] for an element nested
 * inside those components. Only includes PascalCase names (the
 * standard React component naming convention).
 */
function getComponentAncestry(path) {
  const ancestry = [];
  let cur = path.parentPath;

  while (cur) {
    if (cur.isFunctionDeclaration() || cur.isArrowFunctionExpression() || cur.isFunctionExpression()) {
      let name = cur.node.id?.name
        || (cur.parentPath?.isVariableDeclarator() && cur.parentPath.node.id?.name)
        || (cur.parentPath?.isExportDefaultDeclaration() && "DefaultExport")
        || null;

      if (name && /^[A-Z]/.test(name)) ancestry.unshift(name);
    }

    if (cur.isClassDeclaration() || cur.isClassExpression()) {
      const name = cur.node.id?.name;
      if (name && /^[A-Z]/.test(name)) ancestry.unshift(name);
    }

    cur = cur.parentPath;
  }

  return ancestry;
}

/**
 * Compute the structural hash and human-readable path for an element.
 *
 * The identity string is built from file path, component ancestry,
 * element type, sibling index, and stable props — then SHA-256'd
 * and truncated to `hashLength` hex characters.
 *
 * @param {NodePath} path       - Babel path for the JSXElement
 * @param {string} relativePath - File path relative to project root
 * @param {number} hashLength   - Hex characters in the output (default 10)
 * @returns {{ hash: string, structuralPath: string, identityString: string }}
 */
function computeElementHash(path, relativePath, hashLength = 10) {
  const elementType = getElementType(path.node.openingElement);
  const stableProps = extractStableProps(path.node);
  const siblingIndex = computeSiblingIndex(path);
  const ancestry = getComponentAncestry(path);

  // Build the identity string — order matters for determinism
  const parts = [
    `file:${relativePath}`,
    ...ancestry.map((a) => `component:${a}`),
    `element:${elementType}`,
    `nth:${siblingIndex}`,
  ];

  for (const key of Object.keys(stableProps).sort()) {
    parts.push(`prop:${key}=${stableProps[key]}`);
  }

  const identityString = parts.join("|");
  const hash = crypto.createHash("sha256").update(identityString).digest("hex").substring(0, hashLength);

  // Human-readable path for the manifest
  const readableParts = [relativePath, ...ancestry];
  let desc = elementType;
  if (stableProps.id) desc += `#${stableProps.id}`;
  if (stableProps.name) desc += `[name=${stableProps.name}]`;
  if (stableProps.type) desc += `[type=${stableProps.type}]`;
  if (stableProps.role) desc += `[role=${stableProps.role}]`;
  if (stableProps.className) {
    desc += `.${stableProps.className.split(" ").slice(0, 2).join(".")}`;
  }
  if (siblingIndex > 0) desc += `:nth(${siblingIndex})`;
  readableParts.push(desc);

  return { hash, structuralPath: readableParts.join(" > "), identityString };
}

module.exports = {
  computeElementHash,
  getElementType,
  extractStableProps,
  getComponentAncestry,
  computeSiblingIndex,
  STABLE_PROPS,
};
