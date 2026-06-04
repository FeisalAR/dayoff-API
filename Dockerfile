ARG NODE_IMAGE=node:24-alpine

FROM $NODE_IMAGE

# Set timezone to Asia/Jakarta
RUN apk update && \
    apk add --no-cache dumb-init tzdata && \
    cp /usr/share/zoneinfo/Asia/Jakarta /etc/localtime && \
    echo "Asia/Jakarta" > /etc/timezone && \
    apk del tzdata

# Set working directory
WORKDIR /usr/src/app

# Copy package files
COPY package*.json ./

# Install dependencies
RUN npm ci --omit=dev --fetch-timeout=600000 --fetch-retries=5

# Copy application files
COPY . .

# Create OpenShift-friendly writable app directory
RUN mkdir -p data && \
    chgrp -R 0 /usr/src/app && \
    chmod -R g=u /usr/src/app

# Switch to non-root user
USER node

# Set environment variables (can be overridden by OpenShift secrets/configmaps)
ENV NODE_ENV=production
ENV TZ=Asia/Jakarta
ENV PORT=3008
ENV HOLIDAY_API_PRIMARY=https://hari-libur-api.vercel.app/api
ENV HOLIDAY_API_BACKUP=https://libur.deno.dev/api
ENV HOLIDAY_API_SECOND_BACKUP=https://tanggalmerah.upset.dev/api/holidays

# Expose port
EXPOSE 3008

# Start application
CMD ["dumb-init", "node", "app.js"]
