# Cấu trúc monorepo

```text
apps/
  api/          NestJS, Prisma, migration, seed và API tests
  web/          Next.js, React, TypeScript và Tailwind
  mobile/       Mốc triển khai Expo Router ở Phase 5
packages/
  api-client/   Tích hợp web với REST
  types/        Kiểu DTO dùng chung
  utils/        Định dạng locale và các tiện ích độc lập nền tảng
  ui/           Primitive dùng chung của web
  config/       Cấu hình TypeScript
docs/           Hồ sơ thiết kế và triển khai
infra/          Nginx và cấu hình triển khai
.github/        CI
```

pnpm workspace giữ lockfile tập trung. API giữ migration cạnh schema. Packages dùng mã nguồn TypeScript và được Next biên dịch trong web build. Mobile sẽ dùng cùng contract với transport phù hợp cho SecureStore.
