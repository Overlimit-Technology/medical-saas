"""Rediseño Zensya (sesión 6). Pasa clases de color fijas de Tailwind a los tokens de Zensya (sistema-diseno.md).
Uso: python3 scripts/rediseno-tokens.py archivo1.tsx archivo2.tsx ...  (imprime cuántos cambios por archivo)"""
import re, sys

PREFIXES = r"(?:hover:|focus:|focus-visible:|active:|group-hover:|disabled:|placeholder:|md:|sm:|lg:|xl:)*"
MAP = [
  # Texto
  (r"text-slate-(?:950|900|800|700)", "text-ink"),
  (r"text-slate-(?:600|500)", "text-ink-2"),
  (r"text-slate-(?:400|300)", "text-ink-3"),
  (r"text-gray-(?:900|800|700)", "text-ink"),
  (r"text-gray-(?:600|500)", "text-ink-2"),
  (r"text-gray-(?:400|300)", "text-ink-3"),
  # Fondos
  (r"bg-white", "bg-surface"),  # bg-white/NN (vidrio sobre color) se deja igual
  (r"bg-slate-(?:50|100)(?:/\d+)?", "bg-surface-2"),
  (r"bg-gray-(?:50|100)(?:/\d+)?", "bg-surface-2"),
  (r"bg-slate-200(?:/\d+)?", "bg-line"),
  (r"bg-slate-(?:900|800)", "bg-accent"),
  # Bordes
  (r"border-slate-(?:50|100|200|300)(?:/\d+)?", "border-line"),
  (r"border-gray-(?:100|200|300)(?:/\d+)?", "border-line"),
  (r"divide-slate-(?:50|100|200)", "divide-line"),
  (r"ring-slate-(?:100|200|300)", "ring-line"),
  # Marca vieja (#19b3bc y variantes)
  (r"bg-\[#(?:19b3bc|0f9ea8|159ea7|0f8f98|14a3ac)\](?:/(\d+))?", "bg-accent"),
  (r"text-\[#(?:19b3bc|0f9ea8|159ea7|0f8f98|14a3ac)\]", "text-accent-strong"),
  (r"border-\[#(?:19b3bc|0f9ea8|159ea7)\](?:/\d+)?", "border-accent"),
  (r"ring-\[#(?:19b3bc|0f9ea8)\](?:/\d+)?", "ring-accent"),
  # Estados
  (r"bg-(?:rose|red)-(?:50|100)(?:/\d+)?", "bg-danger-soft"),
  (r"text-(?:rose|red)-(?:400|500|600|700|800)", "text-danger"),
  (r"border-(?:rose|red)-(?:100|200|300)(?:/\d+)?", "border-danger/30"),
  (r"bg-(?:rose|red)-(?:500|600)", "bg-danger"),
  (r"bg-(?:amber|yellow|orange)-(?:50|100)(?:/\d+)?", "bg-warning-soft"),
  (r"text-(?:amber|yellow|orange)-(?:500|600|700|800|900)", "text-warning"),
  (r"border-(?:amber|yellow|orange)-(?:100|200|300)(?:/\d+)?", "border-warning/30"),
  (r"bg-(?:emerald|green)-(?:50|100)(?:/\d+)?", "bg-success-soft"),
  (r"text-(?:emerald|green)-(?:500|600|700|800)", "text-success"),
  (r"border-(?:emerald|green)-(?:100|200|300)(?:/\d+)?", "border-success/30"),
  (r"bg-(?:emerald|green)-(?:500|600)", "bg-success"),
  (r"bg-(?:sky|blue|cyan|teal|indigo|violet)-(?:50|100)(?:/\d+)?", "bg-accent-soft"),
  (r"text-(?:sky|blue|cyan|teal|indigo|violet)-(?:500|600|700|800)", "text-accent-strong"),
  (r"border-(?:sky|blue|cyan|teal|indigo|violet)-(?:100|200|300)(?:/\d+)?", "border-accent/30"),
  (r"bg-(?:sky|blue|cyan|teal|indigo|violet)-(?:500|600)", "bg-accent"),
]

def run(path):
    s = open(path).read()
    n = 0
    for pat, rep in MAP:
        rx = re.compile(r'(?<![\w-])(' + PREFIXES + r')' + pat + r'(?![\w/-])')
        s, k = rx.subn(lambda m: m.group(1) + rep, s)
        n += k
    # Texto blanco sobre el acento: usar on-accent (contraste en ambos temas)
    s2, k = re.subn(r'(bg-accent(?![\w-])[^"`]*?)\btext-white\b', r'\1text-on-accent', s)
    s2, k2 = re.subn(r'\btext-white\b([^"`]*?bg-accent(?![\w-]))', r'text-on-accent\1', s2)
    n += k + k2
    open(path, 'w').write(s2)
    return n

for p in sys.argv[1:]:
    print(run(p), p)

EXTRA = [
  (r"from-\[#(?:19b3bc|14a3ac)\]", "from-accent"),
  (r"to-\[#(?:0f8f98|0f9ea8|159ea7)\]", "to-accent-strong"),
  (r"bg-\[#(?:19b3bc|0f9ea8)\]/\[0\.0\d\]", "bg-accent-soft"),
  (r"shadow-\[#19b3bc\]", "shadow-accent"),
  (r"text-\[#19b3bc\]/(\d+)", r"text-accent/\1"),
  (r"bg-\[#e9f7f8\]", "bg-accent-soft"),
  (r"(hover:)?bg-\[#159ea7\]", r"\1bg-accent"),
]
def extra(path):
    s = open(path).read(); n = 0
    for pat, rep in EXTRA:
        s, k = re.subn(pat, rep, s); n += k
    open(path, 'w').write(s); return n
if __name__ == "__main__":
    for p in sys.argv[1:]:
        extra(p)

MORE = [
  (r"(?<![\w-])((?:hover:|focus:|focus-visible:|active:|group-hover:)*)bg-slate-900/(\d+)", r"\1bg-ink/\2"),
  (r"(?<![\w-])((?:hover:|focus:|focus-visible:|active:|group-hover:)*)border-(?:blue|indigo|sky|cyan)-(?:400|500)(?![\w/-])", r"\1border-accent"),
  (r"(?<![\w-])((?:hover:|focus:|focus-visible:|active:|group-hover:)*)border-(?:rose|red)-(?:400|500)(?![\w/-])", r"\1border-danger"),
  (r"(?<![\w-])((?:hover:|focus:|focus-visible:|active:|group-hover:)*)border-slate-400(?![\w/-])", r"\1border-ink-3"),
  (r"(?<![\w-])((?:hover:|focus:|focus-visible:|active:|group-hover:)*)bg-slate-(?:300|400)(?![\w/-])", r"\1bg-ink-3"),
  (r"(?<![\w-])((?:hover:|focus:|focus-visible:|active:|group-hover:)*)text-(?:blue|indigo|sky)-400(?![\w/-])", r"\1text-accent"),
  (r"(?<![\w-])((?:hover:|focus:|focus-visible:|active:|group-hover:)*)text-amber-400(?![\w/-])", r"\1text-warning"),
]
def more(path):
    s = open(path).read()
    for pat, rep in MORE:
        s = re.sub(pat, rep, s)
    open(path, 'w').write(s)
if __name__ == "__main__":
    for p in sys.argv[1:]:
        more(p)
