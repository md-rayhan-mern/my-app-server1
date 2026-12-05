import { Router } from "express";
import { userCreateRouter } from "./user/userCreate.js";
import { loginRouter } from "./user/login.js";
import { post_feed } from "./post.routes.js";
import { reactionRouter } from "./reaction.route.js";
import { commentRouter } from "./comment.route.js";
import { notificationRouter } from "./notification.route.js";
import { friendshipRoute } from "./friendship.route.js";

export const mainRoute = Router();
const moduleRoutes = [
  {
    path: "/api/v1/",
    router: userCreateRouter,
  },
  {
    path: "/api/v1/",
    router: loginRouter,
  },
  {
    path: "/api/v1/posts",
    router: post_feed,
  },
  {
    path: "/api/v1/reactions",
    router: reactionRouter,
  },
  {
    path: "/api/v1/comments",
    router: commentRouter,
  },
  {
    path: "/api/v1/notifications",
    router: notificationRouter,
  },
  {
    path: "/api/v1/friends",
    router: friendshipRoute,
  },
];
moduleRoutes.forEach((route) => {
  mainRoute.use(route.path, route.router);
});
//1st
//6b0297dc22419a5f934af0e3
//eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.eyJpZCI6IjZiMDI5N2RjMjI0MTlhNWY5MzRhZjBlMyIsImlhdCI6MTc5NjUwMDI4MSwiZXhwIjoxNzk2NTAzODgxfQ.BwSIdrgpoE4oQTrnaTah7ssk0hafnEVNoLQ0xwjtxSY
//2nd
// eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.eyJpZCI6IjZhZjhhNTAwZjQ1ZDdlNjg1Y2NlYWEzMyIsImlhdCI6MTc5NjUwMDU3MiwiZXhwIjoxNzk2NTA0MTcyfQ.0NVfAQ2SnzEoWjMhr2GSRPyI1rjZm2hvqcPYz100-FM
//6af8a500f45d7e685cceaa33
