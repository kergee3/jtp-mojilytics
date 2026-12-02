# 拡張機能のアイコンを作る（spec 9 章）。元絵 source.png（白地に黒）から public/icon/{16,32,48,128}.png を作る。
# 使い方: python scripts/icons/make-icons.py   （Pillow が必要: pip install pillow）
#
# - 白を透明にして余白を切り、正方形にする（輪郭のなめらかさは明るさから不透明度を作って保つ）
# - 暗いツールバーでも見えるように、薄緑の角丸の台の上に置く
# - 16・32・48px は線を太らせて、縮小してもつぶれにくくする
# - 128px は外側 16px を透明にし、内側 96px に台と絵柄を置く（Chrome ウェブストアのガイドライン）

from pathlib import Path
from PIL import Image, ImageDraw, ImageFilter

HERE = Path(__file__).resolve().parent
OUT = HERE.parent.parent / "public" / "icon"

# サイズごとの (台の大きさ, 絵柄の大きさ, 角の丸み, 線を太らせる量（1024px の元絵での画素数。奇数）)
SPECS = {16: (16, 14, 3, 41), 32: (32, 27, 6, 21), 48: (48, 40, 9, 11), 128: (96, 80, 18, 5)}
SUPERSAMPLE = 8
# 台の色（薄緑）
PLATE_COLOR = (194, 241, 200, 255)


def load_glyph() -> Image.Image:
    """元絵を、透明な背景に黒い絵柄の 1024px の正方形にする"""
    im = Image.open(HERE / "source.png").convert("RGBA")
    white = Image.new("RGBA", im.size, (255, 255, 255, 255))
    alpha = Image.alpha_composite(white, im).convert("L").point(lambda v: 255 - v)
    glyph = Image.merge("RGBA", (Image.new("L", im.size, 0),) * 3 + (alpha,))
    glyph = glyph.crop(alpha.point(lambda v: 255 if v > 16 else 0).getbbox())
    side = max(glyph.size)
    square = Image.new("RGBA", (side, side), (0, 0, 0, 0))
    square.paste(glyph, ((side - glyph.width) // 2, (side - glyph.height) // 2))
    return square.resize((1024, 1024), Image.LANCZOS)


def thicken(img: Image.Image, k: int) -> Image.Image:
    if k <= 1:
        return img
    a = img.getchannel("A").filter(ImageFilter.MaxFilter(k))
    return Image.merge("RGBA", (*img.split()[:3], a))


def plate(glyph: Image.Image, size: int, art: int, radius: int, k: int) -> Image.Image:
    """薄緑の角丸の台（size px）の中央に絵柄（art px）を置く。大きく描いてから縮小してなめらかにする"""
    s = SUPERSAMPLE
    big = Image.new("RGBA", (size * s, size * s), (0, 0, 0, 0))
    ImageDraw.Draw(big).rounded_rectangle([0, 0, size * s - 1, size * s - 1], radius=radius * s, fill=PLATE_COLOR)
    a = art * s
    big.alpha_composite(thicken(glyph, k).resize((a, a), Image.LANCZOS), ((size * s - a) // 2, (size * s - a) // 2))
    return big.resize((size, size), Image.LANCZOS)


def main() -> None:
    glyph = load_glyph()
    OUT.mkdir(parents=True, exist_ok=True)
    for n, (size, art, radius, k) in SPECS.items():
        icon = Image.new("RGBA", (n, n), (0, 0, 0, 0))
        icon.alpha_composite(plate(glyph, size, art, radius, k), ((n - size) // 2, (n - size) // 2))
        icon.save(OUT / f"{n}.png", optimize=True)
        print(f"public/icon/{n}.png")


if __name__ == "__main__":
    main()
