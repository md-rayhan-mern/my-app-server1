import fs from "fs/promises";
import { asyncWrapper } from "../../../utils/asyncWrapper/asyncWrapper.js";
import { AppError } from "../../../utils/customAppError/customAppError.js";
import { apiResponse } from "../../../utils/apiRespons/apiResponse.js";
import { userMediaService } from "../../../service/user/updateProfilePicService/updateProfilePicService.js";

export const updateProfilePicController = asyncWrapper(
  async (req, res, next) => {
    // ১. JWT মিডলওয়্যার থেকে ইউজারের আইডি নেওয়া
    const userId = req.user?._id || req.user?.id;
    if (!userId) {
      return next(new AppError("Unauthorized access", 401));
    }
    // ২. Multer থেকে আসা ফাইলের পাথ চেক করা
    const localFilePath = req.file?.path;
    if (!localFilePath) {
      return next(
        new AppError("Please select a profile picture to upload", 400),
      );
    }

    // ৩. ফাইলটি আসলেই ছবি (image) কি না তা নিশ্চিত করা
    if (!req.file.mimetype.startsWith("image/")) {
      await fs.unlink(localFilePath).catch(() => {}); // ভুল ফাইল হলে temp থেকে ডিলিট
      return next(
        new AppError("Only image files are allowed for profile picture", 400),
      );
    }

    // ৪. সার্ভিস কল করে ছবি আপলোড ও ডাটাবেস আপডেট করা
    const updatedUser = await userMediaService.profilePicUpload(
      userId,
      localFilePath,
    );
    // ৫. রেসপন্স পাঠানো
    res
      .status(200)
      .json(
        new apiResponse(
          200,
          { user: updatedUser },
          "Profile picture updated successfully!",
        ),
      );
  },
);
