# Menggabungkan web/app.html, app.js, dan pustaka QR menjadi satu index.html
import os, sys
r = lambda p: open(p, encoding='utf-8').read()
libs = r('node_modules/qrcode-generator/qrcode.js') + '\n' + r('node_modules/jsqr/dist/jsQR.js')
html = r('web/app.html').replace('/*LIBS*/', libs.replace('</script', '<\\/script')).replace('/*APP*/', r('web/app.js'))
out = sys.argv[1] if len(sys.argv) > 1 else 'dist'
os.makedirs(out, exist_ok=True)
open(os.path.join(out, 'index.html'), 'w', encoding='utf-8').write(html)
open(os.path.join(out, 'sw.js'), 'w', encoding='utf-8').write(r('web/sw.js'))
