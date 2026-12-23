/** Imagen PNG de un gráfico de Reportes: se dibuja con los datos, así sale nítida y con título, fechas y sede. */
export type ImageBar = { label: string; value: number; text: string };

export function downloadChart(title: string, subtitle: string, bars: ImageBar[]) {
  const scale = 2;
  const W = 900;
  const rowH = 34;
  const H = 118 + bars.length * rowH + 24;
  const canvas = document.createElement("canvas");
  canvas.width = W * scale;
  canvas.height = H * scale;
  const c = canvas.getContext("2d");
  if (!c) return;
  c.scale(scale, scale);
  const css = getComputedStyle(document.documentElement);
  const accent = css.getPropertyValue("--rd-accent-mid").trim();
  c.fillStyle = "#ffffff";
  c.fillRect(0, 0, W, H);
  c.fillStyle = "#0d1b2a";
  c.font = "700 24px Syne, sans-serif";
  c.fillText(title, 32, 48);
  c.fillStyle = "#5f6b78";
  c.font = "400 14px Lexend, sans-serif";
  c.fillText(fit(c, subtitle, W - 64), 32, 74);
  const max = Math.max(1, ...bars.map((b) => Math.abs(b.value)));
  bars.forEach((b, i) => {
    const y = 104 + i * rowH;
    c.font = "400 15px Lexend, sans-serif";
    c.fillStyle = "#0d1b2a";
    c.fillText(fit(c, b.label, 230), 32, y + 16);
    c.fillStyle = accent ? `rgb(${accent.split(/\s+/).join(",")})` : "#0d9488";
    c.beginPath();
    c.roundRect(280, y + 3, Math.max(2, (Math.abs(b.value) / max) * 440), 17, 5);
    c.fill();
    c.fillStyle = "#0d1b2a";
    c.font = "600 15px Lexend, sans-serif";
    c.textAlign = "right";
    c.fillText(b.text, W - 32, y + 16);
    c.textAlign = "left";
  });
  canvas.toBlob((blob) => {
    if (!blob) return;
    const a = document.createElement("a");
    a.href = URL.createObjectURL(blob);
    a.download = `${title.toLowerCase().normalize("NFD").replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "")}.png`;
    a.click();
    setTimeout(() => URL.revokeObjectURL(a.href), 1000);
  }, "image/png");
}

function fit(c: CanvasRenderingContext2D, text: string, width: number) {
  if (c.measureText(text).width <= width) return text;
  let t = text;
  while (t.length > 1 && c.measureText(`${t}…`).width > width) t = t.slice(0, -1);
  return `${t}…`;
}
