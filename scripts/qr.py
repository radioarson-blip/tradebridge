import re
import sys
from xml.etree.ElementTree import Element, SubElement, tostring

CODE128_PATTERNS = [
    '212222', '222122', '222221', '121223', '121322', '131222', '122213', '122312', '132212', '221213',
    '221312', '231212', '112232', '122132', '122231', '113222', '123122', '123221', '223211', '221132',
    '221231', '213212', '223112', '312131', '311222', '321122', '321221', '312212', '322112', '322211',
    '212123', '212321', '232121', '111323', '131123', '131321', '112313', '132113', '132311', '211313',
    '231113', '231311', '112133', '112331', '132131', '113123', '113321', '133121', '313121', '211331',
    '231131', '213113', '213311', '213131', '311123', '311321', '331121', '312113', '312311', '332111',
    '314111', '221411', '431111', '111224', '111422', '121124', '121421', '141122', '141221', '112214',
    '112412', '122114', '122411', '142112', '142211', '241211', '221114', '413111', '241112', '134111',
    '111242', '121142', '121241', '114212', '124112', '124211', '411212', '421112', '421211', '212141',
    '214121', '412121', '111143', '111341', '131141', '114113', '114311', '411113', '411311', '113141',
    '114131', '311141', '411131', '211412', '211214', '211232', '2331112',
]


def render_code128_svg(text, quiet=12, bar_height=56, pad_y=6, width=340, height=84):
    values = [104]
    checksum = 104
    for idx, ch in enumerate(text, start=1):
        code = ord(ch)
        if code < 32 or code > 126:
            raise ValueError('Invalid ASCII character for Code 128')
        val = code - 32
        values.append(val)
        checksum += val * idx
    values.append(checksum % 103)
    values.append(106)
    x = 0
    cmds = []
    for val in values:
        pat = CODE128_PATTERNS[val]
        for i, d in enumerate(pat):
            w = int(d)
            if i % 2 == 0:
                cmds.append(f'M{x + quiet} {pad_y}h{w}v{bar_height}h-{w}z')
            x += w
    total_w = x + quiet * 2
    total_h = bar_height + pad_y * 2
    svg = Element('svg', {
        'xmlns': 'http://www.w3.org/2000/svg',
        'viewBox': f'0 0 {total_w} {total_h}',
        'width': str(width),
        'height': str(height),
        'preserveAspectRatio': 'none',
        'role': 'img',
        'data-symbology': 'code128',
        'aria-label': f'Code 128 barcode {text}',
    })
    SubElement(svg, 'rect', {'width': str(total_w), 'height': str(total_h), 'fill': '#ffffff'})
    SubElement(svg, 'path', {'d': ' '.join(cmds), 'fill': '#000000', 'shape-rendering': 'crispEdges'})
    return tostring(svg, encoding='unicode')


def render_qr_svg(value):
    from vendor.qrencoder import QRCode
    qr = QRCode(None, 1)
    qr.addData(value)
    qr.make()
    n = qr.getModuleCount()
    svg = Element('svg', {
        'xmlns': 'http://www.w3.org/2000/svg',
        'viewBox': f'0 0 {n+8} {n+8}',
        'width': '180',
        'height': '180',
        'role': 'img',
        'aria-label': 'Sample QR code',
    })
    SubElement(svg, 'rect', {'width': str(n+8), 'height': str(n+8), 'fill': 'white'})
    cells = ' '.join(f'M{x+4} {y+4}h1v1h-1z' for y in range(n) for x in range(n) if qr.modules[y][x])
    SubElement(svg, 'path', {'d': cells, 'fill': 'black', 'shape-rendering': 'crispEdges'})
    return tostring(svg, encoding='unicode')


if __name__ == '__main__':
    value = sys.argv[1]
    if re.fullmatch(r'TB-[A-Z0-9-]{6,100}', value, re.IGNORECASE):
        print(render_code128_svg(value.upper()))
    elif len(value) <= 450 and value.startswith('TB15|'):
        print(render_qr_svg(value))
    else:
        raise ValueError('Invalid sample code')
