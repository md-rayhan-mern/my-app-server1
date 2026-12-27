import fs from "fs/promises";
import { apiResponse } from "../../../utils/apiRespons/apiResponse.js";
import { AppError } from "../../../utils/customAppError/customAppError.js";
import { asyncWrapper } from "../../../utils/asyncWrapper/asyncWrapper.js";
import { userMediaService } from "../../../service/user/updateProfilePicService/updateProfilePicService.js";

export const updateCoverPhotoController = asyncWrapper(
  async (req, res, next) => {
    // ১. JWT মিডলওয়্যার থেকে ইউজারের আইডি নেওয়া
    const userId = req.user?._id || req.user?.id;
    if (!userId) {
      return next(new AppError("Unauthorized access", 401));
    }

    // ২. Multer থেকে আসা ফাইলের পাথ চেক করা
    const localFilePath = req.file?.path;
    if (!localFilePath) {
      return next(new AppError("Please select a cover photo to upload", 400));
    }

    // ৩. ফাইলটি আসলেই ছবি (image) কি না তা নিশ্চিত করা
    if (!req.file.mimetype.startsWith("image/")) {
      await fs.unlink(localFilePath).catch(() => {}); // ভুল ফাইল হলে temp থেকে ডিলিট
      return next(
        new AppError("Only image files are allowed for cover photo", 400),
      );
    }

    // ৪. সার্ভিস কল করে কভার ফটো আপলোড ও ডাটাবেস আপডেট করা
    const updatedUser = await userMediaService.coverPhotoUpload(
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
          "Cover photo updated successfully!",
        ),
      );
  },
);
