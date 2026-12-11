"""Reject blank simulator PNGs without third-party image dependencies.

This catches blank startup frames; it does not identify or validate application UI.
The status bar and home indicator are excluded from the sampled content region.
"""
import argparse
import collections
import json
import pathlib
import struct
import zlib


def inspect_png(path):
    data = path.read_bytes()
    if data[:8] != b'\x89PNG\r\n\x1a\n':
        raise ValueError('Expected a PNG screenshot')
    compressed = bytearray()
    offset = 8
    while offset < len(data):
        size = struct.unpack_from('>I', data, offset)[0]
        kind = data[offset + 4:offset + 8]
        payload = data[offset + 8:offset + 8 + size]
        if kind == b'IHDR':
            width, height, depth, color, compression, filtering, interlace = struct.unpack('>IIBBBBB', payload)
        elif kind == b'IDAT':
            compressed.extend(payload)
        offset += size + 12
        if kind == b'IEND':
            break
    if depth != 8 or color not in (2, 6) or compression or filtering or interlace:
        raise ValueError('Expected a noninterlaced 8-bit RGB/RGBA simulator PNG')
    channels = 4 if color == 6 else 3
    stride = width * channels
    raw = zlib.decompress(compressed)
    if len(raw) != height * (stride + 1):
        raise ValueError('Unexpected PNG scanline size')
    previous = bytearray(stride)
    samples = []
    for y in range(height):
        start = y * (stride + 1)
        mode = raw[start]
        row = bytearray(raw[start + 1:start + 1 + stride])
        if mode not in range(5):
            raise ValueError('Invalid PNG filter')
        for x in range(stride):
            left = row[x - channels] if x >= channels else 0
            above = previous[x]
            upper_left = previous[x - channels] if x >= channels else 0
            if mode == 1:
                prediction = left
            elif mode == 2:
                prediction = above
            elif mode == 3:
                prediction = (left + above) // 2
            elif mode == 4:
                estimate = left + above - upper_left
                distances = [abs(estimate - value) for value in (left, above, upper_left)]
                prediction = (left, above, upper_left)[distances.index(min(distances))]
            else:
                prediction = 0
            row[x] = (row[x] + prediction) & 255
        if height // 5 <= y < height * 9 // 10 and y % 8 == 0:
            for x in range(width // 20, width * 19 // 20, 8):
                samples.append(tuple(row[x * channels:x * channels + 3]))
        previous = row
    dominant_bin = collections.Counter(tuple(value // 16 for value in pixel) for pixel in samples).most_common(1)[0][0]
    background = tuple(value * 16 + 8 for value in dominant_bin)
    contrast = sum(max(abs(a - b) for a, b in zip(pixel, background)) >= 32 for pixel in samples)
    fraction = contrast / len(samples)
    return dict(passed=fraction >= 0.005, width=width, height=height,
                sampledPixels=len(samples), contrastingFraction=fraction,
                minimumContrastingFraction=0.005,
                scope='Nonblank content check only; excludes status bar and home indicator; not a semantic UI assertion')


if __name__ == '__main__':
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('image', type=pathlib.Path)
    parser.add_argument('--output', type=pathlib.Path)
    args = parser.parse_args()
    result = inspect_png(args.image)
    encoded = json.dumps(result, indent=2) + '\n'
    if args.output:
        args.output.write_text(encoded, encoding='utf8')
    print(encoded, end='')
    raise SystemExit(0 if result['passed'] else 1)
