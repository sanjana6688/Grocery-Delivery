🛒 InstaCart – Full-Stack Grocery Delivery & Inventory Platform

A hyperlocal quick-commerce platform connecting customers, store administrators, and delivery partners through a unified grocery delivery ecosystem.

InstaCart is a full-stack grocery delivery and inventory management platform built using the PERN stack (PostgreSQL, Express.js, React.js, Node.js) and TypeScript. It provides dedicated portals for customers, store administrators, and delivery partners, enabling seamless grocery ordering, inventory management, order tracking, and delivery verification.

The platform focuses on secure multi-role access, real-time order tracking, automated background workflows, and integrated payment processing.

---

🚀 Key Features

👤 1. Multi-Portal Architecture

- Dedicated interfaces for Customers, Store Admins, and Delivery Partners.
- JWT-based authentication and role-based access control (RBAC).
- Secure API access with role-specific permissions.
- Centralized backend architecture powered by Express.js and PostgreSQL.

🛍️ 2. Customer Portal

- Browse grocery products and categories.
- Explore available products and place grocery orders.
- Track order delivery status.
- Monitor delivery progress through live GPS tracking.
- Complete delivery verification using a 6-digit OTP.

🏪 3. Store Admin Portal

- Manage grocery products and inventory.
- Monitor incoming orders and order status.
- Track stock availability.
- Receive automated low-stock email alerts.
- Manage promotional campaigns.

🛵 4. Delivery Partner Portal

- Access assigned delivery orders.
- View delivery-related information.
- Update delivery progress.
- Share GPS location for real-time order tracking.
- Complete deliveries with OTP-based verification.

📍 5. Live GPS Tracking & Delivery Verification

- Implemented real-time delivery tracking using Leaflet.
- GPS location updates are retrieved through 10-second polling.
- Customers can monitor delivery progress.
- Integrated 6-digit OTP verification to validate successful deliveries.

⚙️ 6. Background Workflows & Automation

- Automated rider assignment workflows.
- Scheduled low-stock email notifications.
- Automated promotional campaign workflows.
- Implemented background processing using Inngest and scheduled cron jobs.

💳 7. Payment & Media Integration

- Integrated Stripe Checkout for payment processing.
- Implemented Stripe webhooks for payment event handling.
- Integrated Cloudinary for image and media management.

---

🏗️ System Architecture

InstaCart follows a multi-portal, full-stack architecture with a centralized backend.

                 INSTACART PLATFORM
                         |
          +--------------+--------------+
          |              |              |
      Customer       Store Admin    Delivery Partner
       Portal          Portal          Portal
          |              |              |
          +--------------+--------------+
                         |
                  React.js + TypeScript
                         |
                    REST APIs
                         |
                 Express.js + Node.js
                         |
          +--------------+--------------+
          |              |              |
       PostgreSQL      Inngest       Integrations
          |          Background      |
        Prisma       Workflows        +-- Razorpay
          ORM           |             +-- Cloudinary
                        |
                   Cron Jobs

Architecture Highlights

- Separation of concerns between frontend, backend, and database layers.
- Role-based access across three dedicated portals.
- PostgreSQL for persistent relational data storage.
- Prisma ORM for database interaction.
- Inngest and cron jobs for asynchronous and scheduled workflows.
- External integrations for payments and media management.

---

🧰 Tech Stack

Category| Technologies
Frontend| React.js, TypeScript
Backend| Node.js, Express.js
Database| PostgreSQL
ORM| Prisma
Authentication| JWT
Authorization| Role-Based Access Control (RBAC)
Maps & Tracking| Leaflet, GPS
Payments| Stripe Checkout, Stripe Webhooks
Background Jobs| Inngest, Cron Jobs
Media Management| Cloudinary

---

🔐 Security & Reliability

- JWT-based authentication for protected application access.
- Role-based authorization for Customer, Admin, and Delivery Partner portals.
- Backend-enforced access permissions.
- OTP-based delivery verification.
- Stripe webhook integration for handling payment events.

---

💡 Engineering Highlights

Some of the key engineering challenges addressed in this project include:

1. Multi-role application design: Building three distinct portals with centralized backend services and role-specific permissions.
2. Real-time delivery visibility: Implementing GPS-based tracking with periodic location polling.
3. Delivery verification: Adding OTP-based verification to validate completed deliveries.
4. Workflow automation: Using Inngest and cron jobs to automate rider assignment, inventory alerts, and promotional campaigns.
5. Third-party integrations: Connecting Stripe for payment processing and Cloudinary for media management.

---

🎯 Project Objectives

- Develop a scalable, full-stack quick-commerce application.
- Simplify grocery ordering and inventory management.
- Improve delivery transparency through GPS tracking.
- Secure transactions and delivery completion.
- Reduce manual operations through automated background workflows.

---

👩‍💻 Project Information

Detail| Description
Project Name| InstaCart
Project Type| Full-Stack Web Application
Domain| E-Commerce / Quick Commerce
Development Period| October 2026 – November 2026
Architecture| Multi-Portal Architecture
Stack| PERN + TypeScript

---

📌 Future Enhancements

- Real-time communication using WebSockets.
- Advanced analytics and sales dashboards.
- Intelligent delivery partner allocation.
- Enhanced inventory forecasting.
- Customer order history and personalized recommendations.

---

⭐ Conclusion

InstaCart demonstrates the development of a full-stack, multi-role e-commerce platform that combines secure authentication, inventory management, GPS-based delivery tracking, payment integration, and automated background workflows.

The project showcases practical experience in full-stack development, REST API design, relational database management, application security, third-party integrations, and backend workflow automation.

Built with React.js, Node.js, Express.js, PostgreSQL, and TypeScript.
