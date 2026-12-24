/** How the elements of a web page are turned in space. A picture shows them flat. */

/** What is in it is turned in one space with it. Several other settings make a box flat again. */
export function sharesSpace(element: Element, view: Window): boolean {
  const { transformStyle, overflowX, overflowY, opacity, filter, clip, clipPath, isolation, maskImage, mixBlendMode, contain, willChange } = view.getComputedStyle(element);
  return transformStyle === "preserve-3d" && overflowX === "visible" && overflowY === "visible" && Number(opacity) === 1 && clip === "auto" && isolation === "auto"
    && mixBlendMode === "normal" && [filter, clipPath, maskImage].every((value) => !value || value === "none") && !/paint|strict|content/.test(contain) && !/opacity|filter|mask|clip/.test(willChange);
}

/** How an element is turned in space, together with the boxes around it that share the same space. */
export function spaceOf(element: Element, view: Window): DOMMatrix {
  const { transform, rotate, scale, translate } = view.getComputedStyle(element);
  const turn = rotate.split(" ");
  const parts = [
    /^\S+ \S+ \S/.test(translate) ? `translateZ(${translate.split(" ")[2]!})` : "",
    rotate === "none" ? "" : turn.length === 1 ? `rotate(${rotate})` : turn.length === 2 ? `rotate${turn[0]!.toUpperCase()}(${turn[1]!})` : `rotate3d(${turn.join(",")})`,
    scale === "none" ? "" : `scale3d(${[...scale.split(" "), ...(scale.includes(" ") ? [] : [scale]), "1"].slice(0, 3).join(",")})`,
    transform === "none" ? "" : transform,
  ];
  const own = new DOMMatrix(parts.join(" ").trim() || "none");
  const outer = element.parentElement;
  return outer && sharesSpace(outer, view) ? spaceOf(outer, view).multiply(own) : own;
}

/** True if letters in it lean so far that they turn into lines. */
export function isSlanted(element: Element, view: Window): boolean {
  let all = new DOMMatrix();
  for (let outer: Element | null = element; outer; outer = outer.parentElement) {
    const { transform } = view.getComputedStyle(outer);
    if (transform !== "none") all = new DOMMatrix(transform).multiply(all);
  }
  return Math.abs(all.a * all.d - all.b * all.c) < 0.35 * Math.hypot(all.a, all.b) * Math.hypot(all.c, all.d);
}

export function showsBack(element: Element, view: Window): boolean {
  const m = spaceOf(element, view);
  const face = m.m11 * m.m22 - m.m12 * m.m21;
  const volume = m.m31 * (m.m12 * m.m23 - m.m13 * m.m22) - m.m32 * (m.m11 * m.m23 - m.m13 * m.m21) + m.m33 * face;
  return face * volume < 0;
}

/** Size of the letters as they are drawn, after all changes of the size of the boxes around them. In pixels. */
export function drawnSize(element: Element, view: Window): number {
  const size = Number.parseFloat(view.getComputedStyle(element).fontSize) || 0;
  let by = 1;
  const drawing = element.closest("svg");
  if (drawing && "getScreenCTM" in element) {
    const { a, b, c, d } = (element as SVGGraphicsElement).getScreenCTM() ?? new DOMMatrix();
    return size * Math.sqrt(Math.abs(a * d - b * c));
  }
  for (let outer: Element | null = element; outer; outer = outer.parentElement) {
    const { transform, scale, display } = view.getComputedStyle(outer);
    if (display === "inline") continue;
    if (transform !== "none") {
      const { a, b, c, d } = new DOMMatrix(transform);
      by *= Math.sqrt(Math.abs(a * d - b * c));
    }
    if (scale && scale !== "none") {
      const [x = 1, y = x] = scale.split(" ").map(Number);
      by *= Math.sqrt(Math.abs(x * y));
    }
  }
  return size * by;
}
