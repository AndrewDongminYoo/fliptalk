#!/usr/bin/env bash
set -euo pipefail
# Usage: bash scripts/generate-share-card.sh /path/to/NotoSansKR.ttf
# Font source: https://github.com/google/fonts/tree/main/ofl/notosanskr (SIL OFL).
# The font is used only to render this image, not shipped to web browsers.
cd "$(dirname "$0")/.."
font="$(realpath "${1:?Provide a local Noto Sans KR font file}")"
magick -size 1200x630 xc:'#f7f7f3' \
  -fill '#385bbd' -draw 'circle 82,77 98,77' \
  -fill '#e06447' -draw 'circle 105,77 121,77' \
  -font "$font" -fill '#242b35' -pointsize 28 -annotate +145+88 '마주보기 번역' \
  -pointsize 56 -annotate +65+225 '한 기기로,' -annotate +65+305 '서로의 언어로.' \
  -fill '#505864' -pointsize 25 -annotate +68+385 '마주 앉아 나누는 실시간 번역' \
  -pointsize 22 -annotate +68+435 '번역을 확인하고, 승인한 말만 전달하세요.' \
  -fill '#385bbd' -draw 'roundrectangle 65,500 340,560 30,30' \
  -fill white -pointsize 22 -annotate +97+538 '화면은 둘, 기기는 하나' \
  -fill '#242b35' -draw 'roundrectangle 765,65 1110,565 36,36' \
  -fill '#eef1fc' -draw 'roundrectangle 777,77 1098,303 25,25' \
  -fill '#fcedea' -draw 'roundrectangle 777,327 1098,553 25,25' \
  -fill '#385bbd' -pointsize 19 -annotate +802+116 'ENGLISH' \
  -fill '#242b35' -pointsize 30 -annotate +802+197 'Hello!' \
  -fill '#505864' -pointsize 23 -annotate +802+246 '안녕하세요!' \
  -fill '#e06447' -pointsize 19 -annotate +802+371 '한국어' \
  -fill '#242b35' -pointsize 30 -annotate +802+449 '반가워요!' \
  -fill '#505864' -pointsize 23 -annotate +802+498 'Nice to meet you!' \
  -strip PNG24:public/share-card.png
