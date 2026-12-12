"""Recorte LOCAL de produto/pessoa (estúdio de vídeo, 12/12/2026). Roda num contêiner próprio, sem rede.

Uso: recortar <foto-original> <saida.png> [peca|pessoa|peca-inteira]
  pessoa        pessoa/objeto principal sem o fundo — isnet-general-use (borda precisa, ~1,5 GB de memória)
  peca          só a peça de cima (camiseta)  — região da u2net_cloth_seg + borda da isnet
  peca-inteira  roupa inteira (cima + baixo)  — idem

Fidelidade por construção: o recorte usa OS MESMOS pixels da foto original (nada é redesenhado); só ganha
transparência fora da máscara e é cortado na caixa do que foi recortado. O original nunca é alterado.
Termina com UMA linha JSON: { ok, ... }.
Modelo (12/12/2026): o BiRefNet-lite passava de 6 GB e morria por falta de memória (dentro da sessão do agente e também
num contêiner próprio de 6 GB); o ISNet recorta a mesma foto em ~3 s com pico de 1,5 GB.
"""
import json
import sys

import numpy as np
from PIL import Image
from rembg import new_session

PERSON = "isnet-general-use"
MODELS = {"peca": f"u2net_cloth_seg+{PERSON}", "peca-inteira": f"u2net_cloth_seg+{PERSON}", "pessoa": PERSON}


def refine_region(mask, size):
    """Região da peça: fechamento morfológico, buracos preenchidos, maior componente e uma margem (a borda real vem da
    máscara da pessoa). SciPy (já instalado com o rembg); trabalha em 1/4 da resolução e volta ao tamanho original."""
    from scipy import ndimage
    w, h = size
    small = np.array(Image.fromarray(mask).resize((max(1, w // 4), max(1, h // 4)), Image.Resampling.NEAREST)) > 127
    r = max(4, int(min(small.shape) * 0.05))
    yy, xx = np.ogrid[-r:r + 1, -r:r + 1]
    disk = (xx * xx + yy * yy) <= r * r
    closed = ndimage.binary_closing(small, structure=disk, iterations=2)
    labels, n = ndimage.label(closed)
    if n > 1:
        sizes = ndimage.sum(closed, labels, range(1, n + 1))
        closed = labels == (1 + int(np.argmax(sizes)))
    filled = ndimage.binary_fill_holes(closed)
    q = max(2, r // 2)
    yq, xq = np.ogrid[-q:q + 1, -q:q + 1]
    grown = ndimage.binary_dilation(filled, structure=(xq * xq + yq * yq) <= q * q)
    return np.array(Image.fromarray((grown * 255).astype(np.uint8)).resize(size, Image.Resampling.BILINEAR))


def done(payload, code=0):
    print(json.dumps(payload, ensure_ascii=False))
    sys.exit(code)


def main():
    if len(sys.argv) < 3:
        done({"ok": False, "error": "uso: recortar <foto> <saida.png> [peca|pessoa|peca-inteira]"}, 2)
    src, dst = sys.argv[1], sys.argv[2]
    mode = sys.argv[3] if len(sys.argv) > 3 else "peca"
    if mode not in MODELS:
        done({"ok": False, "error": f"modo desconhecido: {mode}"}, 2)
    if not dst.endswith(".png"):
        done({"ok": False, "error": "a saída precisa ser .png (transparência)"}, 2)
    img = Image.open(src).convert("RGB")
    person = np.array(new_session(PERSON).predict(img)[0].convert("L").resize(img.size, Image.Resampling.LANCZOS))
    if mode == "pessoa":
        m = person
    else:
        # A máscara de roupa (u2net_cloth_seg, 768 px, por classe) é grosseira: buracos e bordas serrilhadas. Ela só define
        # a REGIÃO da peça (fechada, sem buracos, maior componente); a BORDA vem da máscara precisa da pessoa (ISNet).
        cloth = np.array(new_session("u2net_cloth_seg").predict(img, cc="upper" if mode == "peca" else "full")[0].convert("L").resize(img.size, Image.Resampling.NEAREST))
        region = refine_region((cloth > 127).astype(np.uint8) * 255, img.size)
        m = np.minimum(person, region)
    ys, xs = np.where(m > 16)
    if not len(xs):
        done({"ok": False, "error": "nada foi recortado nesta foto com este modo"}, 3)
    out = img.convert("RGBA")
    out.putalpha(Image.fromarray(m))
    box = (int(xs.min()), int(ys.min()), int(xs.max()) + 1, int(ys.max()) + 1)
    out.crop(box).save(dst, optimize=True)
    done({"ok": True, "modo": mode, "modelo": MODELS[mode], "original": list(img.size), "recorte": [box[2] - box[0], box[3] - box[1]],
          "caixa": list(box), "cobertura": round(float((m > 16).mean()), 3), "saida": dst})


if __name__ == "__main__":
    main()
