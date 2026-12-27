import { User } from "../../../schema/user/user.model.js";
import { AppError } from "../../../utils/customAppError/customAppError.js";
import {
  uploadOnCloudinary,
  deleteFromCloudinaryByUrl,
} from "../../../utils/cloudinary/cloudinary.js";

class UserMediaService {
  // ১. প্রোফাইল পিকচার আপলোড সার্ভিস
  async profilePicUpload(userId, localFilePath) {
    if (!localFilePath) {
      throw new AppError("Profile picture file is required", 400);
    }
    const user = await User.findById(userId);
    if (!user) {
      throw new AppError("User not found", 404);
    }
    // আলাদা ফোল্ডারে নতুন প্রোফাইল ছবি আপলোড

    const uploadedImage = await uploadOnCloudinary(
      localFilePath,
      "social_app_users/profile_pics",
    );
    if (!uploadedImage?.secure_url) {
      throw new AppError("Failed to upload profile picture to Cloudinary", 500);
    }

    // আগের ছবি থাকলে Cloudinary থেকে ডিলিট করা
    if (user.profilePic) {
      await deleteFromCloudinaryByUrl(user.profilePic);
    }

    // ডাটাবেসে নতুন URL সেভ করা
    user.profilePic = uploadedImage.secure_url;
    const updatedUser = await user.save({ validateBeforeSave: false });

    const userResponse = updatedUser.toObject();
    delete userResponse.password;
    delete userResponse.refreshToken;

    return userResponse;
  }

  // ২. কভার ফটো আপলোড সার্ভিস
  async coverPhotoUpload(userId, localFilePath) {
    if (!localFilePath) {
      throw new AppError("Cover photo file is required", 400);
    }
    const user = await User.findById(userId);
    if (!user) {
      throw new AppError("User not found", 404);
    }

    // আলাদা ফোল্ডারে নতুন কভার ফটো আপলোড
    const uploadedImage = await uploadOnCloudinary(
      localFilePath,
      "social_app_users/cover_photos",
    );

    if (!uploadedImage?.secure_url) {
      throw new AppError("Failed to upload cover photo to Cloudinary", 500);
    }

    // আগের কভার ফটো থাকলে Cloudinary থেকে ডিলিট করা
    if (user.coverPhoto) {
      await deleteFromCloudinaryByUrl(user.coverPhoto);
    }
    // ডাটাবেসে নতুন URL সেভ করা
    user.coverPhoto = uploadedImage.secure_url;
    const updatedUser = await user.save({ validateBeforeSave: false });

    const userResponse = updatedUser.toObject();
    delete userResponse.password;
    delete userResponse.refreshToken;

    return userResponse;
  }
}

// ক্লাসের একটি ইনস্ট্যান্স এক্সপোর্ট করা হলো যাতে কন্ট্রোলারে সরাসরি মেথডগুলো কল করা যায়
export const userMediaService = new UserMediaService();
