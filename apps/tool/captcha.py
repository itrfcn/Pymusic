# -*- coding: utf-8 -*-
"""自绘 SVG 验证码。

- 纯标准库实现，不引入 Pillow / Redis 等额外依赖。
- 验证码答案存在 Flask session 中，一次性使用并带时效。
- 输出为 image/svg+xml，前端 <img> 直接可用。
"""
import secrets
import random
import time

# 去掉易混淆字符：0/O、1/I/L、2/Z、8/B
_ALPHABET = "23456789ACDEFGHJKMNPQRTUVWXY"
_CAPTCHA_LENGTH = 4
_EXPIRE_SECONDS = 180

_session_key_code = "captcha_code"
_session_key_time = "captcha_time"


def issue_captcha() -> str:
    """生成验证码 SVG，并把答案写入 session。"""
    code = "".join(secrets.choice(_ALPHABET) for _ in range(_CAPTCHA_LENGTH))

    rnd = random.SystemRandom()
    width, height = 110, 40
    parts = [
        f'<svg xmlns="http://www.w3.org/2000/svg" width="{width}" height="{height}" viewBox="0 0 {width} {height}" role="img" aria-label="验证码">',
        f'<rect width="{width}" height="{height}" fill="#161b22"/>',
    ]

    # 干扰线
    for _ in range(3):
        x1, y1 = rnd.randint(0, width - 1), rnd.randint(0, height - 1)
        x2, y2 = rnd.randint(0, width - 1), rnd.randint(0, height - 1)
        parts.append(
            f'<line x1="{x1}" y1="{y1}" x2="{x2}" y2="{y2}" stroke="#2a323d" stroke-width="1"/>'
        )

    # 字符
    for i, ch in enumerate(code):
        x = 16 + i * 24
        y = 27 + rnd.randint(-3, 3)
        rot = rnd.randint(-16, 16)
        size = rnd.randint(20, 24)
        fill = "#5eb3f0" if i % 2 == 0 else "#e8eaee"
        parts.append(
            f'<text x="{x}" y="{y}" fill="{fill}" font-size="{size}" font-weight="700" '
            f'font-family="monospace" text-anchor="middle" '
            f'transform="rotate({rot} {x} {y})">{ch}</text>'
        )

    # 干扰点
    for _ in range(8):
        cx, cy = rnd.randint(0, width - 1), rnd.randint(0, height - 1)
        parts.append(f'<circle cx="{cx}" cy="{cy}" r="1" fill="#2a323d"/>')

    parts.append("</svg>")
    svg = "".join(parts)

    from flask import session
    session[_session_key_code] = code
    session[_session_key_time] = time.time()
    return svg


def check_captcha(user_input: str) -> bool:
    """校验并消费验证码（一次性），不匹配或过期返回 False。"""
    from flask import session

    stored = session.get(_session_key_code)
    issued_at = session.get(_session_key_time, 0)
    session.pop(_session_key_code, None)
    session.pop(_session_key_time, None)

    if not stored or not user_input:
        return False
    if time.time() - issued_at > _EXPIRE_SECONDS:
        return False
    return str(user_input).strip().upper() == stored
