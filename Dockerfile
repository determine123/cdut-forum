# 成理校内论坛（过渡期单机镜像：Node 零依赖服务端 + 同源托管网页端）
# 默认使用仓库内置的零构建轻量网页端 `web-flow/`，服务器 git clone 后无需 Flutter SDK 即可直接构建上线。
# 如需切换为 Flutter Web 产物，可传构建参数：--build-arg WEB_SRC=build/web
FROM node:22-alpine AS runtime

ARG WEB_SRC=web-flow

WORKDIR /app

ENV NODE_ENV=production \
    HOST=0.0.0.0 \
    PORT=4190 \
    WEB_ROOT=/app/web

COPY --chown=node:node server/server.mjs server/smtp.mjs server/store.mjs server/cas.mjs ./server/
COPY --chown=node:node ${WEB_SRC} ./web

RUN test -f /app/web/index.html && mkdir -p /data && chown node:node /data

USER node

EXPOSE 4190

HEALTHCHECK --interval=30s --timeout=5s --start-period=5s --retries=3 \
  CMD node -e "const h=require('node:http'),p=process.env.PORT||4190;h.get('http://127.0.0.1:'+p+'/api/v1/health',r=>{let b='';r.on('data',c=>b+=c);r.on('end',()=>{try{process.exit(r.statusCode===200&&JSON.parse(b).ok===true?0:1)}catch{process.exit(1)}})}).on('error',()=>process.exit(1));"

CMD ["node", "server/server.mjs"]
