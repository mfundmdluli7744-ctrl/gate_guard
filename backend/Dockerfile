FROM python:3.12-slim

WORKDIR /app

COPY requirements.txt .
RUN pip install --no-cache-dir -r requirements.txt

COPY . .

# Create a volume mount point for persistent DB storage
RUN mkdir -p /data
ENV DB_PATH=/data/database.db

EXPOSE 5000

CMD ["python", "wsgi.py"]
