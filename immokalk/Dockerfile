# Immo-Rechner: nur Python-Standardbibliothek, gerechnet wird im Browser. Anmeldung prüft der Stack zugang (ZUGANG_URL).
FROM python:3.13-slim
ENV PYTHONUNBUFFERED=1 TZ=Europe/Berlin PORT=8090 DATEN=/data
RUN mkdir -p /data /work && chown 1000:1000 /data /work
COPY app /app
USER 1000:1000
EXPOSE 8090
HEALTHCHECK --interval=60s --timeout=5s CMD python -c "import urllib.request;urllib.request.urlopen('http://localhost:8090/api/health',timeout=4)"
CMD ["python", "/app/server.py"]
