"""Export favicon and install-icon sizes from the Open Social monogram."""
from base64 import b64encode
from io import BytesIO
from pathlib import Path
from PIL import Image
root = Path(__file__).resolve().parent.parent
image = Image.open(root / 'branding' / 'os-monogram.png').convert('RGB')
icons = root / 'public' / 'icons'
icons.mkdir(exist_ok=True)
for name, size in [('icon-192', 192), ('os-icon-192', 192), ('icon-512', 512),
                   ('os-icon-512', 512), ('apple-touch-icon', 180), ('maskable-512', 512),
                   ('os-maskable-512', 512), ('favicon-32', 32)]:
    image.resize((size, size), Image.Resampling.LANCZOS).save(icons / f'{name}.png')
buffer = BytesIO()
image.resize((64, 64), Image.Resampling.LANCZOS).save(buffer, format='PNG')
encoded = b64encode(buffer.getvalue()).decode()
(root / 'public' / 'favicon.svg').write_text(
    f'<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 64 64">'
    f'<image width="64" height="64" href="data:image/png;base64,{encoded}"/></svg>\n')
