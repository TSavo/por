// The map's Picture command (#396): the Local or Region map as it is drawn, saved as a PNG. The map's
// look comes from the page's stylesheet, so each shape carries its computed style into a copy of the
// map, with the game font inlined, and the copy is drawn on a canvas over the map's own background.

const styled = ["fill", "fill-opacity", "stroke", "stroke-width", "stroke-dasharray", "stroke-linecap", "stroke-linejoin",
  "stroke-opacity", "opacity", "font-family", "font-size", "font-weight", "paint-order", "text-anchor", "dominant-baseline"];

/** A file name for the picture: the map's title in lower case, as "map-sokal-keep.png". */
export function pictureName(title) {
  const words = String(title ?? "").toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "");
  return `map-${words || "area"}.png`;
}

async function fontFace(url) {
  try {
    const bytes = await (await fetch(url)).blob();
    const data = await new Promise((done, failed) => {
      const reader = new FileReader();
      reader.onload = () => done(reader.result);
      reader.onerror = failed;
      reader.readAsDataURL(bytes);
    });
    return `@font-face { font-family: "Game Web Font"; src: url(${data}) format("woff2"); font-weight: 700; }`;
  } catch {
    return "";
  }
}

/** The SVG `svg` drawn as a PNG data: URL, `width` pixels wide, over `background`. */
export async function mapPicture(svg, { width = 1024, background = "#100e12", fontUrl = "/font.woff2" } = {}) {
  const copy = svg.cloneNode(true);
  const from = [svg, ...svg.querySelectorAll("*")];
  const to = [copy, ...copy.querySelectorAll("*")];
  from.forEach((shape, index) => {
    const style = getComputedStyle(shape);
    const target = to[index];
    if (style.display === "none" || style.visibility === "hidden") { target.setAttribute("display", "none"); return; }
    target.removeAttribute("class");
    target.setAttribute("style", styled.map((name) => `${name}:${style.getPropertyValue(name)}`).join(";"));
  });
  const [x, y, w, h] = (svg.getAttribute("viewBox") ?? "0 0 1 1").split(/[\s,]+/).map(Number);
  const height = Math.round(width * h / w);
  copy.setAttribute("xmlns", "http://www.w3.org/2000/svg");
  copy.setAttribute("width", String(width));
  copy.setAttribute("height", String(height));
  copy.removeAttribute("hidden");
  const style = document.createElementNS("http://www.w3.org/2000/svg", "style");
  style.textContent = await fontFace(fontUrl);
  const ground = document.createElementNS("http://www.w3.org/2000/svg", "rect");
  for (const [name, value] of Object.entries({ x, y, width: w, height: h, fill: background })) ground.setAttribute(name, String(value));
  copy.prepend(style, ground);
  let text = new XMLSerializer().serializeToString(copy);
  if (!/^<svg[^>]* xmlns=/.test(text)) text = text.replace(/^<svg/, '<svg xmlns="http://www.w3.org/2000/svg"');
  // The page's policy lets images come from data: URLs only, so the map goes in as one.
  const image = new Image();
  await new Promise((done, failed) => {
    image.onload = done;
    image.onerror = () => failed(new Error("The map did not draw"));
    image.src = `data:image/svg+xml;charset=utf-8,${encodeURIComponent(text)}`;
  });
  const canvas = document.createElement("canvas");
  canvas.width = width;
  canvas.height = height;
  canvas.getContext("2d").drawImage(image, 0, 0, width, height);
  return canvas.toDataURL("image/png");
}

/** Hands the browser the picture `url` (a data: URL) to save as `name`. */
export function savePicture(url, name) {
  const link = document.createElement("a");
  link.href = url;
  link.download = name;
  document.body.append(link);
  link.click();
  link.remove();
}
