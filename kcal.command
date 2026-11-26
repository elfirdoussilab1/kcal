#!/bin/bash
# Double-click this file in Finder to start kcal.
cd "$(dirname "$0")"
exec python3 server.py
