#!/usr/bin/env python3
"""把「走路／跑步動畫壓縮檔」轉成遊戲用的精靈圖（img/w<編號>.png）與設定檔（img/w<編號>.json）。

用法：
  python tools/make_walk.py <壓縮檔.zip 或影格資料夾> <棋子編號> [--loop 起-止] [--fps N] [--ref 影格編號] [--img img資料夾]

  棋子編號：大廳提示文字上的「棋子 N」（1 起算），例如棋子 9 → 圖檔 p8.png → 輸出 w8.png / w8.json。
  壓縮檔內容：frame_000.png、frame_001.png…（透明背景），可附 timing.json。
  需要 Python 3 與 Pillow、numpy（pip install pillow numpy）。

做了什麼：
  1. 找出「和靜態圖最像」的影格當基準，等比縮放並對齊（高度一致、水平置中、腳底對齊），所有影格套用同一組位移，動作不會抖。
  2. 先修剪開頭／結尾站著不動的影格，再自動找最順的循環範圍（頭尾差異不超過一般相鄰影格）；可用 --loop 手動指定（影格編號從 0 起算）。
  3. 影格畫面可以比靜態圖大（例如騎乘、揮武器）：設定檔記錄格子相對靜態圖的位置與大小，遊戲會照位置疊上去。
  4. 合成 6 欄的精靈圖（256 色壓縮），並寫出設定檔。播放速度預設為原速的 1.75 倍（限制在 10～20 格/秒），可用 --fps 指定。
"""
import argparse, glob, json, math, os, sys, tempfile, zipfile
import numpy as np
from PIL import Image

K = 0.75          # 靜態圖座標 → 精靈圖像素（192×256 的靜態圖在精靈圖裡是 144×192）
COLS = 6
MARGIN = 4        # 格子四周多留的邊（靜態圖座標）


def load_frames(src):
    if src.lower().endswith('.zip'):
        tmp = tempfile.mkdtemp(prefix='walk_')
        zipfile.ZipFile(src).extractall(tmp)
        src = tmp
    fr = sorted(glob.glob(os.path.join(src, '**', 'frame_*.png'), recursive=True))
    if not fr:
        sys.exit('找不到 frame_*.png')
    tj = glob.glob(os.path.join(src, '**', 'timing.json'), recursive=True)
    timing = json.load(open(tj[0], encoding='utf8')) if tj else {}
    return fr, timing


def comp(im, size=(96, 96)):
    a = np.asarray(im.convert('RGBA').resize(size, Image.LANCZOS)).astype(float)
    al = a[..., 3:4] / 255
    return a[..., :3] * al + 128 * (1 - al)


def norm(im):
    im = im.convert('RGBA'); b = im.getchannel('A').getbbox()
    return comp(im.crop(b), (96, 128))


def pick_loop(frames_c):
    n = len(frames_c)
    D = np.array([[np.abs(frames_c[i] - frames_c[j]).mean() for j in range(n)] for i in range(n)])
    adj = float(np.mean([D[k][k + 1] for k in range(n - 1)]))
    min_len = max(16, n // 2)
    cands = [(i, j) for i in range(n) for j in range(i + min_len - 1, n)]
    for factor in (0.8, 1.1):
        ok = [(j - i + 1, -D[j][i], i, j) for i, j in cands if D[j][i] <= adj * factor]
        if ok:
            L, nj, i, j = max(ok)
            return i, j, float(D[j][i]), adj
    i, j = min(cands, key=lambda c: D[c[1]][c[0]])
    return i, j, float(D[j][i]), adj


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument('src'); ap.add_argument('piece', type=int)
    ap.add_argument('--loop'); ap.add_argument('--fps', type=float); ap.add_argument('--ref', type=int)
    ap.add_argument('--img', default=os.path.join(os.path.dirname(os.path.abspath(__file__)), '..', 'img'))
    a = ap.parse_args()
    idx = a.piece - 1
    static = Image.open(os.path.join(a.img, f'p{idx}.png')).convert('RGBA')
    fr, timing = load_frames(a.src)
    n_all = len(fr)
    print(f'棋子 {a.piece}（p{idx}.png，{static.size}）　影格 {n_all} 張（{Image.open(fr[0]).size}）')

    # 1) 基準影格：和靜態圖最像的那一格
    sn = norm(static)
    diffs = [float(np.abs(norm(Image.open(f)) - sn).mean()) for f in fr]
    ref = a.ref if a.ref is not None else int(np.argmin(diffs))
    print(f'基準影格 {ref}（和靜態圖的差異 {diffs[ref]:.1f}；其他最像的：{sorted(diffs)[1]:.1f}）')
    sb = static.getchannel('A').getbbox(); rb = Image.open(fr[ref]).getchannel('A').getbbox()
    sh_, sw_ = (sb[3] - sb[1]) / (rb[3] - rb[1]), (sb[2] - sb[0]) / (rb[2] - rb[0])
    s = (sh_ + sw_) / 2 if abs(sw_ / sh_ - 1) < 0.08 else sh_
    print(f'縮放 {s:.4f}（以高度算 {sh_:.4f}／以寬度算 {sw_:.4f}{"　⚠ 兩者差太多，請目視檢查" if abs(sw_ / sh_ - 1) >= 0.08 else ""}）')
    ox_f = (sb[0] + sb[2]) / 2 - (rb[0] + rb[2]) / 2 * s     # 影格像素 → 靜態圖座標：u = p*s + offset
    oy_f = sb[3] - rb[3] * s

    # 2) 循環範圍
    small = [comp(Image.open(f)) for f in fr]
    if a.loop:
        i0, j0 = map(int, a.loop.split('-')); d_adj = float(np.mean([np.abs(small[k] - small[k + 1]).mean() for k in range(n_all - 1)]))
        jump = float(np.abs(small[j0] - small[i0]).mean())
    else:
        # 先修剪首尾「站著不動」的影格（和下一格幾乎一樣）：不然每循環一次棋子就會站著平移一下
        adj_all = [float(np.abs(small[k] - small[k + 1]).mean()) for k in range(n_all - 1)]
        thr = 0.2 * float(np.median(adj_all)); lo, hi, k = 0, n_all - 1, 0
        while k < n_all - 1 and adj_all[k] < thr: k += 1
        if k > 0: lo = k + 1
        m = n_all - 2
        while m >= 0 and adj_all[m] < thr: m -= 1
        if m < n_all - 2: hi = m
        if hi - lo < 15: lo, hi = 0, n_all - 1
        if lo > 0 or hi < n_all - 1: print(f'修剪站著不動的影格：開頭 {lo} 格、結尾 {n_all - 1 - hi} 格（保留第 {lo}–{hi} 格）')
        i0, j0, jump, d_adj = pick_loop(small[lo:hi + 1]); i0 += lo; j0 += lo
    loop = list(range(i0, j0 + 1)); n = len(loop)
    print(f'循環範圍 {i0}–{j0}（{n} 格）；頭尾接縫差異 {jump:.1f}（一般相鄰影格 {d_adj:.1f}）')

    # 3) 格子範圍：涵蓋循環範圍內所有影格（靜態圖座標）
    bbs = [Image.open(fr[k]).getchannel('A').getbbox() for k in loop]
    ux0 = min(b[0] for b in bbs) * s + ox_f; ux1 = max(b[2] for b in bbs) * s + ox_f
    uy0 = min(b[1] for b in bbs) * s + oy_f; uy1 = max(b[3] for b in bbs) * s + oy_f
    cfg_ox = math.floor((ux0 - MARGIN) * K); cfg_oy = math.floor((uy0 - MARGIN) * K)
    cw = math.ceil((ux1 + MARGIN) * K) - cfg_ox; ch = math.ceil((uy1 + MARGIN) * K) - cfg_oy
    print(f'動畫範圍（靜態圖座標）x {ux0:.0f}～{ux1:.0f}、y {uy0:.0f}～{uy1:.0f}；靜態圖 {static.width}×{static.height}；格子 {cw}×{ch}')

    rows = -(-n // COLS); sheet = Image.new('RGBA', (cw * COLS, ch * rows), (0, 0, 0, 0))
    for j, k in enumerate(loop):
        im = Image.open(fr[k]).convert('RGBA')
        r = im.resize((round(im.width * s * K), round(im.height * s * K)), Image.LANCZOS)
        cell = Image.new('RGBA', (cw, ch), (0, 0, 0, 0))
        cell.paste(r, (round(ox_f * K - cfg_ox), round(oy_f * K - cfg_oy)), r)
        sheet.paste(cell, ((j % COLS) * cw, (j // COLS) * ch))

    orig_fps = float(timing.get('fps', 12))
    fps = a.fps if a.fps else max(10, min(20, round(orig_fps * 1.75)))
    cfg = dict(n=n, cols=COLS, w=cw, h=ch, fps=fps, sw=round(static.width * K), sh=round(static.height * K), ox=cfg_ox, oy=cfg_oy)
    os.makedirs(a.img, exist_ok=True)
    png = os.path.join(a.img, f'w{idx}.png'); js = os.path.join(a.img, f'w{idx}.json')
    sheet.quantize(colors=256, method=Image.Quantize.FASTOCTREE, dither=Image.Dither.NONE).save(png, optimize=True)
    json.dump(cfg, open(js, 'w', encoding='utf8'))
    print(f'輸出 {png}（{os.path.getsize(png) // 1024} KB）與 {js}\n設定 {cfg}')


if __name__ == '__main__':
    main()
