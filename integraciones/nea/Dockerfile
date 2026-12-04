FROM ghcr.io/kevinrivm/nea-agent:2.0.2@sha256:afff9ca086c6acd01e7689f46137bfbc89035ecd71baf1e1c264f1715908716e

USER root
COPY aplicar-horario.py /tmp/aplicar-horario.py
RUN python /tmp/aplicar-horario.py /app/app && rm /tmp/aplicar-horario.py
USER 10001:10001
