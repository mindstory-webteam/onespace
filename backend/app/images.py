"""Image validation (replaces PHP getimagesize checks)."""
import io

from PIL import Image, UnidentifiedImageError

_MIMES = {"JPEG": "image/jpeg", "PNG": "image/png", "WEBP": "image/webp"}


def validate_image(content: bytes, max_side: int) -> str | None:
    """Return the MIME type for a real JPEG/PNG/WebP image within max_side pixels, else None."""
    try:
        with Image.open(io.BytesIO(content)) as img:
            fmt = img.format
            width, height = img.size
            img.verify()
    except (UnidentifiedImageError, OSError, ValueError, Image.DecompressionBombError):
        return None
    if fmt not in _MIMES or width > max_side or height > max_side:
        return None
    return _MIMES[fmt]
