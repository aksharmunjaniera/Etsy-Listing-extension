FROM python:3.12-slim
ENV PYTHONUNBUFFERED=1 PYTHONDONTWRITEBYTECODE=1
WORKDIR /app
COPY backend/requirements.txt /app/backend/requirements.txt
RUN pip install --no-cache-dir -r /app/backend/requirements.txt
COPY backend/server.py backend/era_attributes.py backend/era_listing.py backend/era_updates.py backend/config.example.json /app/backend/
CMD ["python", "backend/server.py"]
