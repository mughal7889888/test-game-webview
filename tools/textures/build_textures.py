"""Generates the tileable PBR ground textures, bark, water and foliage atlas.

Run:  python tools/textures/build_textures.py [ground|leaves]     (needs numpy, scipy, pillow)
*_a.webp  albedo with cavity occlusion    *_n.webp  R,G = tangent normal, B = roughness
"""
import os
import sys
from multiprocessing import Pool

import numpy as np
from PIL import Image
from scipy.ndimage import gaussian_filter
from scipy.spatial import cKDTree

OUT = os.path.join(os.path.dirname(os.path.abspath(__file__)), "../../public/assets/textures")
N = 1024
rng = np.random.default_rng(42)


def spectral(beta, lo=1, hi=N, seed=0, n=N, stretch=(1, 1)):
    """Tileable fractal noise, 0..1."""
    r = np.random.default_rng(seed)
    f = np.fft.fft2(r.standard_normal((n, n)))
    k = np.fft.fftfreq(n) * n
    kk = np.hypot(k[:, None] * stretch[1], k[None, :] * stretch[0])
    kk[0, 0] = 1
    a = np.fft.ifft2(f * kk ** (-beta) * (kk >= lo) * (kk <= hi)).real
    a = (a - a.mean()) / a.std()
    return np.clip(a * 0.18 + 0.5, 0, 1)


def voronoi(count, seed, n=N):
    r = np.random.default_rng(seed)
    p = r.random((count, 2)) * n
    g = np.stack(np.meshgrid(np.arange(n), np.arange(n)), -1).reshape(-1, 2).astype(float)
    d, i = cKDTree(p, boxsize=n).query(g, k=2)
    return d[:, 0].reshape(n, n), d[:, 1].reshape(n, n), i[:, 0].reshape(n, n)


def blur(a, s):
    return gaussian_filter(a, s, mode="wrap")


def ss(a, b, x):
    t = np.clip((x - a) / (b - a), 0, 1)
    return t * t * (3 - 2 * t)


def lerp(a, b, t):
    t = t[..., None]
    return np.asarray(a) * (1 - t) + np.asarray(b) * t


def cavity(h, s=6, k=3.0):
    return np.clip(1 + (h - blur(h, s)) * k, 0.35, 1.35)


def save(name, col, h, rough, strength):
    gx = (np.roll(h, -1, 1) - np.roll(h, 1, 1)) * strength
    gy = (np.roll(h, -1, 0) - np.roll(h, 1, 0)) * strength
    l = np.sqrt(gx * gx + gy * gy + 1)
    nrm = np.stack([-gx / l * 0.5 + 0.5, gy / l * 0.5 + 0.5, np.broadcast_to(rough, h.shape)], -1)
    im = lambda a: Image.fromarray((np.clip(a, 0, 1) * 255 + 0.5).astype(np.uint8))
    im(col).save(f"{OUT}/{name}_a.webp", quality=86, method=5)
    im(nrm).save(f"{OUT}/{name}_n.webp", quality=90, method=5)


def scatter(h, col, count, seed, painter):
    """Stamp small height+colour sprites with wraparound."""
    r = np.random.default_rng(seed)
    for _ in range(count):
        sh, sc, sa = painter(r)
        s = sh.shape[0]
        x, y = r.integers(0, N, 2)
        ix = (np.arange(s) + x) % N
        iy = (np.arange(s) + y) % N
        g = np.ix_(iy, ix)
        m = sa > 0.5
        base = h[g].mean()
        hh, cc = h[g], col[g]
        hh[m] = (base + sh)[m]
        # soft contact shadow just outside the sprite
        sh_m = blur(sa, 2.5) * (~m)
        cc *= (1 - 0.55 * sh_m)[..., None]
        cc[m] = sc[m]
        h[g], col[g] = hh, cc


def leaf_painter(sizes, palette, hgt=0.10):
    def f(r):
        s = int(r.integers(*sizes))
        a = r.random() * 6.283
        y, x = np.mgrid[0:s, 0:s] / (s - 1) * 2 - 1
        u, v = x * np.cos(a) + y * np.sin(a), -x * np.sin(a) + y * np.cos(a)
        w = 0.42 * r.uniform(0.7, 1.15) * np.sqrt(np.clip(1 - u * u, 0, 1)) * (1 - 0.35 * u)
        m = (np.abs(v) < w).astype(float)
        c = np.array(palette[r.integers(len(palette))]) * r.uniform(0.6, 1.25)
        vein = np.exp(-(v / 0.03) ** 2) + 0.35 * (np.sin((u + np.abs(v)) * 26) > 0.86)
        blot = 0.8 + 0.4 * np.sin(u * 5 + r.random() * 6) * np.sin(v * 7)
        col = np.clip(c[None, None] * (blot + 0.35 * vein)[..., None], 0, 1)
        curl = hgt * (0.45 + 0.7 * np.abs(v) * r.uniform(0, 1.6) + 0.2 * u * r.uniform(-1, 1)) + 0.02 * vein
        return curl, col, m
    return f


def pebble_painter(sizes, palette):
    def f(r):
        s = int(r.integers(*sizes))
        y, x = np.mgrid[0:s, 0:s] / (s - 1) * 2 - 1
        a = r.random() * 6.283
        t = np.arctan2(y, x)
        rad = 0.78 + 0.1 * np.sin(2 * t + a) + 0.06 * np.sin(3 * t + a * 2) + 0.03 * np.sin(5 * t)
        d = np.hypot(x, y * r.uniform(1, 1.35)) / rad
        m = (d < 1).astype(float)
        dome = np.sqrt(np.clip(1 - d * d, 0, 1))
        c = np.array(palette[r.integers(len(palette))]) * r.uniform(0.6, 1.3)
        return dome * s * 0.0035, np.clip(c[None, None] * (0.62 + 0.45 * dome)[..., None], 0, 1), m
    return f


def ground():
    # --- mud: churned clods, slick low areas
    b, m, f = spectral(1.7, 1, 40, 1), spectral(1.2, 10, 160, 2), spectral(0.6, 60, 500, 3)
    ridg = 1 - np.abs(spectral(1.5, 4, 60, 4) - 0.5) * 2
    h = b * 0.8 + m * 0.42 + f * 0.10 + ridg ** 3 * 0.35
    wet = 1 - ss(0.72, 0.98, blur(h, 3))
    col = lerp((0.215, 0.140, 0.082), (0.36, 0.250, 0.155), ss(0.6, 1.2, h) * 0.7 + f * 0.35)
    col = lerp(col, np.array((0.135, 0.085, 0.050)), wet * 0.75)
    scatter(h, col, 300, 5, pebble_painter((6, 20), [(0.33, 0.29, 0.25), (0.26, 0.21, 0.17), (0.4, 0.36, 0.31)]))
    save("mud", col * cavity(h, 7, 0.9)[..., None], h, 0.82 - wet * 0.52 + f * 0.08, 5.0)

    # --- forest floor: soil, litter, twigs
    b, f = spectral(1.6, 1, 60, 11), spectral(0.7, 40, 500, 12)
    h = b * 0.5 + f * 0.1
    col = lerp((0.10, 0.072, 0.045), (0.19, 0.135, 0.08), f)
    pal = [(0.30, 0.18, 0.08), (0.22, 0.125, 0.06), (0.36, 0.245, 0.11), (0.17, 0.10, 0.055), (0.17, 0.19, 0.065), (0.42, 0.29, 0.12)]
    scatter(h, col, 2600, 13, leaf_painter((22, 52), pal))
    scatter(h, col, 500, 14, leaf_painter((30, 62), pal + [(0.12, 0.17, 0.05)], 0.14))
    moss = ss(0.52, 0.66, spectral(1.5, 2, 30, 15) + (spectral(0.4, 80, 500, 16) - 0.5) * 0.35)
    g = spectral(0.2, 120, 500, 17)
    col = lerp(col, lerp((0.055, 0.085, 0.018), (0.17, 0.225, 0.05), g), moss * 0.8)
    h = h + moss * g * 0.09
    save("litter", col * cavity(h, 5, 2.0)[..., None], h, 0.78 + 0.14 * f + moss * 0.08, 4.2)

    # --- grass / moss undergrowth: thousands of short blades
    h, col = spectral(1.7, 1, 40, 21) * 0.25, np.zeros((N, N, 3)) + (0.045, 0.055, 0.018)
    r = np.random.default_rng(22)
    lo = spectral(1.6, 1, 14, 23)
    for layer in range(5):
        cnt = 5200
        x, y, a = r.random(cnt) * N, r.random(cnt) * N, r.random(cnt) * 6.283
        L, bend = r.uniform(18, 48, cnt), r.uniform(-0.03, 0.03, cnt)
        tone = r.uniform(0.6, 1.2, cnt)
        warm = r.random(cnt)
        for s in np.linspace(0, 1, 60):
            ang = a + bend * L * s
            for o in (-1, 0, 1):
                ix = (x + np.cos(a) * L * s + np.cos(ang + 1.57) * (o * (1 - s) * 1.3 + bend * L * s * s * 8)).astype(int) % N
                iy = (y + np.sin(a) * L * s + np.sin(ang + 1.57) * (o * (1 - s) * 1.3 + bend * L * s * s * 8)).astype(int) % N
                l = lo[iy, ix]
                c = np.stack([0.13 + 0.10 * warm, 0.205 + 0.05 * l, 0.045 + 0.01 * warm], -1) * (tone * (0.45 + 0.75 * s) * (0.5 + layer * 0.13))[:, None]
                col[iy, ix] = c
                h[iy, ix] = 0.2 + layer * 0.12 + s * 0.12 - abs(o) * 0.05
    save("grass", blur3(col) * cavity(h, 4, 1.2)[..., None], blur(h, 0.7), 0.72 + 0.15 * (1 - h), 2.6)

    # --- rock: weathered, layered and fractured, with lichen
    warp, warp2 = spectral(1.8, 1, 30, 32), spectral(1.7, 1, 40, 33)
    row, colm = np.mgrid[0:N, 0:N]
    d1, d2, _ = voronoi(30, 31)
    wy = (row + ((warp - 0.5) * 320).astype(int)) % N
    wx = (colm + ((warp2 - 0.5) * 320).astype(int)) % N
    crack = ss(0, 9, (d2 - d1)[wy, wx])
    ridge = 1 - np.abs(spectral(1.45, 2, 260, 34) - 0.5) * 3.4
    b, m, f = spectral(1.9, 1, 60, 35), spectral(1.35, 6, 300, 36), spectral(0.5, 80, 500, 37)
    strata = np.abs(((row / N * 7 + warp * 4.0 + warp2) % 1) - 0.5) * 2
    h = b * 0.8 + m * 0.5 + np.clip(ridge, 0, 1) * 0.4 + crack * 0.12 + strata * 0.22 + f * 0.05
    col = lerp((0.150, 0.143, 0.135), (0.37, 0.350, 0.322), m * 0.8 + b * 0.3) * (0.78 + 0.35 * strata)[..., None]
    col = lerp(col, np.array((0.29, 0.20, 0.125)), ss(0.55, 0.75, spectral(1.5, 2, 40, 38)) * 0.35)
    lich = ss(0.60, 0.68, spectral(1.1, 6, 200, 39)) * crack
    col = lerp(col, np.array((0.36, 0.38, 0.27)), lich * 0.45)
    col = col * (0.72 + 0.28 * crack)[..., None]
    save("rock", col * cavity(h, 8, 1.5)[..., None], h, 0.80 - 0.12 * b + 0.08 * f, 4.5)

    # --- bark
    n1, n2 = spectral(1.2, 3, 200, 41, stretch=(1, 5)), spectral(0.7, 30, 500, 42, stretch=(1, 3))
    rid = 1 - np.abs(n1 - 0.5) * 3.2
    h = np.clip(rid, 0, 1) * -0.6 + n2 * 0.22 + 0.6
    col = lerp((0.075, 0.055, 0.040), (0.27, 0.225, 0.175), ss(0.15, 0.85, h))
    mo = ss(0.52, 0.66, spectral(1.4, 2, 60, 43))
    col = lerp(col, np.array((0.13, 0.165, 0.055)), mo * 0.6)
    save("bark", col * cavity(h, 5, 1.0)[..., None], h, 0.86, 4.0)

    # --- water: normals + foam mask in B
    h = spectral(1.55, 3, 90, 51)
    d1, d2, _ = voronoi(420, 52)
    foam = np.clip((1 - ss(0, 9, d2 - d1)) * 0.75 + spectral(1.0, 6, 200, 53) * 0.45 - 0.05, 0, 1)
    save("water", np.zeros((N, N, 3)), h, foam, 9.0)
    os.remove(f"{OUT}/water_a.webp")


def blur3(c):
    return np.stack([blur(c[..., i], 0.6) for i in range(3)], -1)


# ------------------------------------------------------------------ foliage atlas (4 x 2 cells)
C = 1024


class Cell:
    def __init__(self):
        self.rgb = np.zeros((C, C, 3))
        self.a = np.zeros((C, C))

    def leaf(self, x, y, ang, L, W, color, shape=(0.55, 1.0), bend=0.0, veins=16, shade=1.0, serr=0.0, vein_c=0.55):
        """Paint one leaf. (x, y) base in 0..1 with y up; ang radians; shape = (peak, tip power)."""
        x0, y0 = x * C, (1 - y) * C
        Lp, Wp = L * C, W * C
        R = int(Lp * 1.15 + Wp) + 3
        ys, xs = max(0, int(y0 - R)), max(0, int(x0 - R))
        ye, xe = min(C, int(y0 + R)), min(C, int(x0 + R))
        if ye <= ys or xe <= xs:
            return
        Y, X = np.mgrid[ys:ye, xs:xe]
        dx, dy = X - x0, -(Y - y0)
        u = (dx * np.cos(ang) + dy * np.sin(ang)) / Lp
        v = (-dx * np.sin(ang) + dy * np.cos(ang)) / Lp - bend * u * u
        pk, tp = shape
        t = np.clip(u, 0, 1)
        w = np.where(t < pk, np.sin(np.minimum(t / pk, 1) * np.pi / 2) ** 0.75, np.clip(np.cos(np.maximum(t - pk, 0) / (1 - pk) * np.pi / 2), 0, 1) ** tp) * W / L / 2
        if serr:
            w = w * (1 - serr * (0.5 + 0.5 * np.sin(u * 60)))
        m = np.clip((w - np.abs(v)) * Lp + 0.5, 0, 1) * (u > 0) * (u < 1)
        if m.max() <= 0:
            return
        q = np.abs(v) / np.maximum(w, 1e-4)
        mid = np.exp(-(np.abs(v) * Lp / max(1.2, Wp * 0.028)) ** 2)
        side = np.clip(np.sin((u - np.abs(v) * 0.9) * veins * 6.283) * 3 - 2.1, 0, 1) * 0.35 * (veins > 0)
        light = np.where(v > 0, 1.10, 0.84) * (1.03 - 0.22 * q ** 2) * (0.8 + 0.3 * t)
        c = np.asarray(color)[None, None] * (light * shade)[..., None]
        c = c + (np.array([0.20, 0.24, 0.08]) * vein_c * shade)[None, None] * (mid * 0.75 + side * 0.5)[..., None]
        S = np.s_[ys:ye, xs:xe]
        # drop shadow on leaves underneath
        sh = np.roll(blur(m, max(1.5, Wp * 0.05)), (3, 2), (0, 1)) * 0.38 if R < 260 else m * 0
        self.rgb[S] = self.rgb[S] * (1 - sh[..., None])
        self.rgb[S] = self.rgb[S] * (1 - m[..., None]) + c * m[..., None]
        self.a[S] = np.maximum(self.a[S], m)

    def stem(self, pts, w0, w1, color):
        pts = np.array(pts, float)
        for i in range(len(pts) - 1):
            a, b = pts[i], pts[i + 1]
            n = int(np.hypot(*(b - a)) * C / 1.5) + 1
            for s in np.linspace(0, 1, n):
                p = a + (b - a) * s
                w = (w0 + (w1 - w0) * (i + s) / (len(pts) - 1)) * C
                cx, cy = p[0] * C, (1 - p[1]) * C
                r = int(w) + 2
                ys, xs, ye, xe = max(0, int(cy) - r), max(0, int(cx) - r), min(C, int(cy) + r + 1), min(C, int(cx) + r + 1)
                if ye <= ys or xe <= xs:
                    continue
                Y, X = np.mgrid[ys:ye, xs:xe]
                m = np.clip(w - np.hypot(X - cx, Y - cy) + 0.5, 0, 1)
                S = np.s_[ys:ye, xs:xe]
                sh = 1.1 - 0.35 * (X - cx) / max(w, 1)
                self.rgb[S] = self.rgb[S] * (1 - m[..., None]) + np.asarray(color)[None, None] * sh[..., None] * m[..., None]
                self.a[S] = np.maximum(self.a[S], m)

    def out(self):
        # bleed colour into transparent texels so mip-maps do not get dark fringes
        w, c = self.a.copy(), self.rgb * self.a[..., None]
        for s in (2, 6, 18, 60, 200):
            bw = gaussian_filter(self.a, s)
            bc = np.stack([gaussian_filter(self.rgb[..., i] * self.a, s) for i in range(3)], -1)
            k = np.clip(1 - w, 0, 1)
            c += bc / np.maximum(bw, 1e-5)[..., None] * (k * (bw > 1e-4))[..., None]
            w += k * (bw > 1e-4)
        a = np.concatenate([np.clip(c, 0, 1), self.a[..., None]], -1)
        return Image.fromarray((a * 255).astype(np.uint8), "RGBA").resize((512, 512), Image.LANCZOS)


def cell_broadleaf(r):
    c = Cell()
    twig = (0.16, 0.115, 0.07)
    tw = [((0.5, 0.02), (0.52, 0.5), (0.49, 0.92))]
    for i in range(7):
        y = 0.15 + i * 0.105
        s = 1 if i % 2 else -1
        tw.append(((0.51, y), (0.51 + s * 0.2, y + 0.13), (0.51 + s * (0.40 - i * 0.022), y + 0.17)))
    for t in tw:
        c.stem(t, 0.006, 0.002, twig)
    todo = []
    for t in tw:
        for k in range(17):
            s = r.uniform(0.12, 1)
            p = np.array(t[0]) * (1 - s) ** 2 + np.array(t[1]) * 2 * s * (1 - s) + np.array(t[2]) * s * s
            d = np.arctan2(t[2][1] - t[0][1], t[2][0] - t[0][0]) + r.choice([-1, 1]) * r.uniform(0.3, 1.25)
            todo.append((p, d))
    r.shuffle(todo)
    for i, (p, d) in enumerate(todo):
        g = np.array([0.115, 0.215, 0.045]) * r.uniform(0.7, 1.35) + np.array([0.06, 0.03, 0]) * r.random() ** 3
        c.leaf(p[0], p[1], d, r.uniform(0.11, 0.17), r.uniform(0.05, 0.075), g, (0.42, 0.9), r.uniform(-0.25, 0.25), 9, 0.62 + 0.55 * i / len(todo))
    return c


def cell_bamboo(r):
    c = Cell()
    tw = [((0.5, 0.0), (0.47, 0.45), (0.53, 0.88))] + [((0.49, y), (0.49 + s * 0.17, y + 0.10), (0.49 + s * 0.33, y + 0.08)) for y, s in ((0.15, 1), (0.28, -1), (0.42, 1), (0.55, -1), (0.68, 1))]
    todo = []
    for t in tw:
        c.stem(t, 0.0045, 0.0015, (0.22, 0.25, 0.08))
        for k in range(12):
            s = r.uniform(0.25, 1)
            p = np.array(t[0]) * (1 - s) ** 2 + np.array(t[1]) * 2 * s * (1 - s) + np.array(t[2]) * s * s
            d = np.arctan2(t[2][1] - t[0][1], t[2][0] - t[0][0]) + r.uniform(-0.9, 0.7) - 0.25
            todo.append((p, d))
    r.shuffle(todo)
    for i, (p, d) in enumerate(todo):
        g = np.array([0.185, 0.285, 0.055]) * r.uniform(0.7, 1.3) + np.array([0.08, 0.04, 0]) * r.random() ** 4
        c.leaf(p[0], p[1], d, r.uniform(0.17, 0.27), r.uniform(0.022, 0.033), g, (0.25, 1.1), r.uniform(-0.35, 0.1), 0, 0.65 + 0.5 * i / len(todo))
    return c


def cell_fern(r):
    c = Cell()
    n = 34
    for i in range(n):
        t = i / (n - 1)
        y = 0.05 + t * 0.88
        L = 0.44 * np.sin(min(1, t * 3.2 + 0.28) * np.pi / 2) * (1 - t) ** 0.72 + 0.015
        for s in (1, -1):
            base = np.pi / 2 - s * (1.32 - t * 0.45)
            m = max(4, int(L * 44))
            for k in range(m):   # pinnules
                q = (k + 0.5) / m
                px, py = 0.5 + np.cos(base) * L * q, y + np.sin(base) * L * q
                for s2 in (1, -1):
                    g = np.array([0.135, 0.27, 0.05]) * r.uniform(0.85, 1.15) * (0.8 + 0.35 * t)
                    c.leaf(px, py, base + s2 * 1.0, 0.030 * (1 - q * 0.62) + 0.006, 0.0125, g, (0.35, 0.8), 0, 0, 1.0 if s2 * s > 0 else 0.86, vein_c=0.2)
            c.stem([(0.5, y), (0.5 + np.cos(base) * L, y + np.sin(base) * L)], 0.0018, 0.001, (0.20, 0.27, 0.07))
    c.stem([(0.5, 0), (0.5, 0.94)], 0.006, 0.0015, (0.17, 0.15, 0.06))
    return c


def cell_big(r):
    c = Cell()
    c.leaf(0.5, 0.0, np.pi / 2, 0.985, 0.50, (0.115, 0.255, 0.045), (0.42, 0.75), 0.0, 13, 1.0, vein_c=0.75)
    # torn edges
    Y, X = np.mgrid[0:C, 0:C] / C
    u, v = 1 - Y, np.abs(X - 0.5)
    for k in range(11):
        y0, s = r.uniform(0.2, 0.9), r.choice([-1, 1])
        w, st = r.uniform(0.004, 0.012), r.uniform(0.10, 0.18)
        cut = (np.abs(u - y0 - v * 0.55) < w * np.clip((v - st) / 0.1, 0, 1)) & ((X - 0.5) * s > 0)
        c.a[cut] = 0
    c.stem([(0.5, 0), (0.5, 0.9)], 0.011, 0.002, (0.27, 0.36, 0.12))
    return c


def cell_grass(r):
    c = Cell()
    for i in range(95):
        x = 0.5 + r.normal() * 0.16
        g = np.array([0.175, 0.265, 0.055]) * r.uniform(0.6, 1.25) + np.array([0.12, 0.07, 0.01]) * r.random() ** 3
        c.leaf(np.clip(x, 0.1, 0.9), -0.01, np.pi / 2 + (0.5 - x) * 1.1 + r.normal() * 0.16, r.uniform(0.45, 0.98), r.uniform(0.013, 0.028), g, (0.2, 1.0), r.uniform(-0.35, 0.35), 0, 0.55 + 0.55 * i / 95, vein_c=0.3)
    return c


def cell_pine(r):
    c = Cell()
    tw = [((0.5, 0), (0.5, 0.5), (0.5, 0.95))]
    for i in range(11):
        y, s = 0.08 + i * 0.075, 1 if i % 2 else -1
        L = 0.42 * (1 - i / 13)
        tw.append(((0.5, y), (0.5 + s * L * 0.5, y + 0.06), (0.5 + s * L, y + 0.10)))
    for t in tw:
        for k in range(150):
            s = r.random()
            p = np.array(t[0]) * (1 - s) ** 2 + np.array(t[1]) * 2 * s * (1 - s) + np.array(t[2]) * s * s
            d = np.arctan2(t[2][1] - t[0][1], t[2][0] - t[0][0]) + r.choice([-1, 1]) * r.uniform(0.4, 1.0)
            c.leaf(p[0], p[1], d, r.uniform(0.045, 0.075), 0.0052, np.array([0.075, 0.150, 0.055]) * r.uniform(0.6, 1.5), (0.3, 0.8), 0, 0, 1, vein_c=0.1)
        c.stem(t, 0.005, 0.002, (0.15, 0.10, 0.06))
    return c


def cell_palm(r):
    c = Cell()
    n = 46
    for i in range(n):
        t = i / (n - 1)
        for s in (1, -1):
            L = 0.47 * max(0.0, np.sin(np.pi * min(1, t * 0.8 + 0.22))) ** 0.6 * (1 - t * 0.35)
            g = np.array([0.150, 0.255, 0.052]) * r.uniform(0.72, 1.25) + np.array([0.08, 0.04, 0]) * r.random() ** 4
            c.leaf(0.5, 0.04 + t * 0.86, np.pi / 2 - s * (1.18 - t * 0.75) + r.normal() * 0.04, L, 0.021, g, (0.25, 0.9), s * -0.18, 0, 1.05 if s > 0 else 0.85, vein_c=0.35)
    c.stem([(0.5, 0), (0.5, 0.95)], 0.009, 0.002, (0.29, 0.31, 0.12))
    return c


def cell_bush(r):
    c = Cell()
    for i in range(190):
        a, q = r.random() * 6.283, np.sqrt(r.random())
        x, y = 0.5 + np.cos(a) * q * 0.36, 0.44 + np.sin(a) * q * 0.36
        g = np.array([0.105, 0.195, 0.05]) * r.uniform(0.65, 1.4)
        c.leaf(x, y, a + r.normal() * 0.7, r.uniform(0.09, 0.14), r.uniform(0.045, 0.062), g, (0.5, 0.7), r.uniform(-0.2, 0.2), 7, 0.5 + 0.6 * i / 190)
    for i in range(9):   # small pale rhododendron blooms
        a, q = r.random() * 6.283, np.sqrt(r.random())
        x, y = 0.5 + np.cos(a) * q * 0.3, 0.46 + np.sin(a) * q * 0.3
        for k in range(5):
            c.leaf(x, y, k * 1.257 + a, 0.030, 0.026, (0.62, 0.16, 0.24), (0.6, 0.5), 0, 0, r.uniform(0.8, 1.1), vein_c=0.1)
    return c


def render_cell(paint, seed):
    return paint(np.random.default_rng(seed)).out()


def leaves():
    names = [cell_broadleaf, cell_bamboo, cell_fern, cell_big, cell_grass, cell_pine, cell_palm, cell_bush]
    atlas = Image.new("RGBA", (2048, 1024))
    with Pool(min(len(names), os.cpu_count() or 1)) as pool:
        for i, im in enumerate(pool.starmap(render_cell, [(f, 100 + i) for i, f in enumerate(names)])):
            atlas.paste(im, ((i % 4) * 512, (i // 4) * 512))
    atlas.save(f"{OUT}/foliage.webp", quality=88, method=5, exact=True)


if __name__ == "__main__":
    what = sys.argv[1] if len(sys.argv) > 1 else "all"
    if what in ("all", "ground"):
        ground()
    if what in ("all", "leaves"):
        leaves()
