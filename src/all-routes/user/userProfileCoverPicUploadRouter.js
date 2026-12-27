import { Router } from "express";
import { updateCoverPhotoController } from "../../controller/user/updateCoverPhotoController/updateCoverPhotoController.js";
import { updateProfilePicController } from "../../controller/user/updateProfilePicController/updateProfilePicController.js";
import { verifyJWT } from "../../middleware/authMiddleware/auth.middleware.js";
import { upload } from "../../middleware/multer/multer.middleware.js";

export const userProfileCoverPicUploadRouter = Router();

userProfileCoverPicUploadRouter.patch(
  "/update-profile-pic",
  verifyJWT,
  upload.single("profilePic"),
  updateProfilePicController,
);

userProfileCoverPicUploadRouter.patch(
  "/update-cover-photo",
  verifyJWT,
  upload.single("coverPhoto"),
  updateCoverPhotoController,
);
