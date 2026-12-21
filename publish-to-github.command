#!/bin/bash
# Double-click to put Desktop Cookie Cutter on GitHub (or to push later updates).
cd "$(dirname "$0")" || exit 1
if ! command -v git >/dev/null; then echo "Git isn't installed. Run: xcode-select --install"; read -n1 -p "Press any key"; exit 1; fi
[ -d .git ] || { git init -q -b main && echo "Created a git repository here."; }
git add -A && git commit -q -m "${1:-Update Desktop Cookie Cutter}" 2>/dev/null && echo "Saved a snapshot." || echo "Nothing new to save."
if git remote get-url origin >/dev/null 2>&1; then
  git push -u origin main && echo "Pushed to GitHub." 
else
  if command -v gh >/dev/null; then
    gh auth status >/dev/null 2>&1 || gh auth login
    read -p "Repository name [desktop-cookie-cutter]: " name; name=${name:-desktop-cookie-cutter}
    read -p "Make it public? (y/N): " pub
    gh repo create "$name" $([ "$pub" = y ] && echo --public || echo --private) --source=. --remote=origin --push
  else
    echo "Create an empty repository on github.com, then run:"
    echo "  git remote add origin https://github.com/YOUR-NAME/desktop-cookie-cutter.git"
    echo "  git push -u origin main"
    echo "(or install the GitHub CLI with: brew install gh)"
  fi
fi
read -n1 -p "Press any key to close"
