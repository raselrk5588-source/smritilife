import mongoose from 'mongoose';
import Pregnancy, { IPregnancy } from '../models/Pregnancy';
import Reminder from '../models/Reminder';
import { bnToEnDigits, enToBnDigits } from './expenseService';
import { formatDateBn, getDhakaMidnight, extractDateFromPeriodMessage } from './periodService';

export interface PregnancyWeekMilestone {
  week: number;
  sizeComparison: string;
  fruitEmoji: string;
  lengthApprox: string;
  weightApprox: string;
  trimester: 1 | 2 | 3;
  babyDevelopment: string;
  momBodyChanges: string;
  tips: string;
}

export const PREGNANCY_WEEKS_DATA: Record<number, PregnancyWeekMilestone> = {
  1: { week: 1, sizeComparison: 'একটি সূক্ষ্ম ডিম্বাণু', fruitEmoji: '✨', lengthApprox: '০.১ মিমি', weightApprox: '০.১ মিলিগ্রাম', trimester: 1, babyDevelopment: 'গর্ভধারণের প্রথম সপ্তাহ শুরু। শরীর নতুন জীবনের জন্য প্রস্তুত হচ্ছে।', momBodyChanges: 'হালকা ক্লান্তি অনুভব হতে পারে।', tips: 'প্রতিদিন ফলিক অ্যাসিড গ্রহণ শুরু করুন।' },
  2: { week: 2, sizeComparison: 'একটি ক্ষুদ্র কোষপুঞ্জ', fruitEmoji: '💫', lengthApprox: '০.২ মিমি', weightApprox: '০.২ মিলিগ্রাম', trimester: 1, babyDevelopment: 'ডিম্বাণু নিষিক্ত হয়ে জরায়ুর দিকে যাত্রা শুরু করে।', momBodyChanges: 'শরীরের তাপমাত্রা সামান্য বাড়তে পারে।', tips: 'পুষ্টিকর খাবার খান ও ক্যাফেইন এড়িয়ে চলুন।' },
  3: { week: 3, sizeComparison: 'একটি ক্ষুদ্র তিলের দানা', fruitEmoji: '🌱', lengthApprox: '০.৩ মিমি', weightApprox: '০.৩ মিলিগ্রাম', trimester: 1, babyDevelopment: 'ব্লাস্টোসিস্ট জরায়ুর দেয়ালে প্রতিস্থাপিত হয়।', momBodyChanges: 'হালকা স্পটিং বা পেটে টানটান ভাব হতে পারে।', tips: 'পর্যাপ্ত পানি পান করুন ও ভারী কাজ এড়িয়ে চলুন।' },
  4: { week: 4, sizeComparison: 'একটি পোস্তদানা', fruitEmoji: '🌾', lengthApprox: '১ মিমি', weightApprox: '১ মিলিগ্রাম', trimester: 1, babyDevelopment: 'ভ্রূণ থেকে স্নায়ুতন্ত্র ও হৃৎপিণ্ড তৈরি শুরু হচ্ছে।', momBodyChanges: 'স্তনে হালকা ব্যথা বা ভারী ভাব লাগতে পারে।', tips: 'নিয়মিত বিশ্রাম নিন ও ডাক্তারের পরামর্শ নিন।' },
  5: { week: 5, sizeComparison: 'একটি ছোট আপেলের বীজ', fruitEmoji: '🍎', lengthApprox: '২ মিমি', weightApprox: '০.১ গ্রাম', trimester: 1, babyDevelopment: 'শিশুর ছোট্ট হৃৎপিণ্ড গঠিত হচ্ছে ও স্পন্দন শুরু হচ্ছে।', momBodyChanges: 'মর্নিং সিকনেস বা হালকা বমি ভাব দেখা দিতে পারে।', tips: 'সকালে শুকনো বিস্কুট বা মুড়ি খেলে বমি ভাব কমে।' },
  6: { week: 6, sizeComparison: 'একটি মিষ্টি মটরশুঁটি', fruitEmoji: '🫛', lengthApprox: '৪-৫ মিমি', weightApprox: '০.২ গ্রাম', trimester: 1, babyDevelopment: 'চোখ, কান ও হাত-পায়ের প্রাথমিক কুঁড়ি দেখা দিচ্ছে।', momBodyChanges: 'ঘন ঘন প্রস্রাবের বেগ ও মেজাজ পরিবর্তন হতে পারে।', tips: 'সারাদিনে অল্প অল্প করে বারবার স্বাস্থ্যকর খাবার খান।' },
  7: { week: 7, sizeComparison: 'একটি নীল ব্লুবেরি', fruitEmoji: '🫐', lengthApprox: '১ সেমি', weightApprox: '০.৫ গ্রাম', trimester: 1, babyDevelopment: 'হাত ও পা দীর্ঘ হচ্ছে এবং মস্তিষ্ক দ্রুত বিকশিত হচ্ছে।', momBodyChanges: 'কিছু খাবারের গন্ধে অনীহা তৈরি হতে পারে।', tips: 'লেবুপানি বা আদা চা বমি ভাব কমাতে সাহায্য করে।' },
  8: { week: 8, sizeComparison: 'একটি লাল রাস্পবেরি', fruitEmoji: '🍇', lengthApprox: '১.৬ সেমি', weightApprox: '১ গ্রাম', trimester: 1, babyDevelopment: 'চোখের পাতা ও নাকের অগ্রভাগ তৈরি হচ্ছে।', momBodyChanges: 'পেটের নিচের অংশে হালকা ভারী অনুভূতি হতে পারে।', tips: 'প্রথম প্রসবপূর্ব চেকআপ ও আল্ট্রাসাউন্ডের প্রস্তুতি নিন।' },
  9: { week: 9, sizeComparison: 'একটি মিষ্টি আঙুর', fruitEmoji: '🍇', lengthApprox: '২.৩ সেমি', weightApprox: '২ গ্রাম', trimester: 1, babyDevelopment: 'হৃৎপিণ্ডের চারটি প্রকোষ্ঠ তৈরি হয়েছে। শিশু এখন ফিটাস পর্যায়ে।', momBodyChanges: 'ক্লান্তি ভাব বাড়তে পারে।', tips: 'দিনে ছোট বিশ্রাম নিন ও ক্যালসিয়ামযুক্ত খাবার খান।' },
  10: { week: 10, sizeComparison: 'একটি লাল স্ট্রবেরি', fruitEmoji: '🍓', lengthApprox: '৩.১ সেমি', weightApprox: '৪ গ্রাম', trimester: 1, babyDevelopment: 'আঙুলের সূক্ষ্ম নখ গঠিত হচ্ছে ও অঙ্গগুলো কাজ শুরু করেছে।', momBodyChanges: 'রক্তের পরিমাণ বাড়ছে, শরীরে শিরা দৃশ্যমান হতে পারে।', tips: 'ঢিলেঢালা আরামদায়ক সুতি পোশাক পরুন।' },
  11: { week: 11, sizeComparison: 'একটি ডালিম দানা / চুন', fruitEmoji: '🍈', lengthApprox: '৪.১ সেমি', weightApprox: '৭ গ্রাম', trimester: 1, babyDevelopment: 'শিশু হাত মুঠো করতে ও হাই তুলতে পারে।', momBodyChanges: 'ত্বক উজ্জ্বল হতে পারে ও চুলের বৃদ্ধি বাড়তে পারে।', tips: 'আঁশযুক্ত শাকসবজি ও ফলমূল বেশি করে খান।' },
  12: { week: 12, sizeComparison: 'একটি পাকা লেবু', fruitEmoji: '🍋', lengthApprox: '৫.৪ সেমি', weightApprox: '১৪ গ্রাম', trimester: 1, babyDevelopment: 'আঙুল নাড়াতে পারে ও কিডনি কাজ শুরু করেছে।', momBodyChanges: 'প্রথম ট্রাইমেস্টারের শেষ; বমি ভাব কমতে শুরু করবে।', tips: 'প্রথম আল্ট্রাসনোগ্রাম (NT Scan) করানোর আদর্শ সময়।' },
  13: { week: 13, sizeComparison: 'একটি মিষ্টি মটর শুঁটি', fruitEmoji: '🫛', lengthApprox: '৭.৪ সেমি', weightApprox: '২৩ গ্রাম', trimester: 1, babyDevelopment: 'শিশুর আঙুলে নিজস্ব ইউনিক ফিঙ্গারপ্রিন্ট তৈরি হয়ে গেছে!', momBodyChanges: 'শরীরে নতুন শক্তি ও খিদে ফিরে আসবে।', tips: 'বাদাম, ফল ও সুষম ডায়েট বজায় রাখুন।' },
  14: { week: 14, sizeComparison: 'একটি পাকা পিচ ফল', fruitEmoji: '🍑', lengthApprox: '৮.৭ সেমি', weightApprox: '৪৩ গ্রাম', trimester: 2, babyDevelopment: 'দ্বিতীয় ট্রাইমেস্টার শুরু! শিশু মুখে ভাবভঙ্গি করতে পারে।', momBodyChanges: 'বেবি বাম্প হালকা দৃশ্যমান হতে শুরু করবে।', tips: 'হালকা হাঁটাচলা শুরু করতে পারেন।' },
  15: { week: 15, sizeComparison: 'একটি মিষ্টি আপেল', fruitEmoji: '🍎', lengthApprox: '১০.১ সেমি', weightApprox: '৭০ গ্রাম', trimester: 2, babyDevelopment: 'শিশুর হাড় শক্ত হচ্ছে এবং বাইরের আলো অনুভব করতে পারে।', momBodyChanges: 'মাড়ি থেকে হালকা রক্ত বা নাক বন্ধ হতে পারে।', tips: 'নরম টুথব্রাশ ব্যবহার করুন ও দাঁতের যত্ন নিন।' },
  16: { week: 16, sizeComparison: 'একটি অ্যাভোকাডো', fruitEmoji: '🥑', lengthApprox: '১১.৬ সেমি', weightApprox: '১০০ গ্রাম', trimester: 2, babyDevelopment: 'শিশুর কান কাজ করছে—মায়ের হৃদস্পন্দন শুনতে পায়!', momBodyChanges: 'পেটের ভেতর হালকা নড়াচড়া অনুভব হতে পারে।', tips: 'শিশুর সাথে শান্ত কণ্ঠে কথা বলুন।' },
  17: { week: 17, sizeComparison: 'একটি মিষ্টি নাশপাতি', fruitEmoji: '🍐', lengthApprox: '১৩ সেমি', weightApprox: '১৪০ গ্রাম', trimester: 2, babyDevelopment: 'ত্বকের নিচে চর্বি জমতে শুরু করেছে।', momBodyChanges: 'কোমর বা লিগামেন্টে হালকা টান অনুভব হতে পারে।', tips: 'বাম কাত হয়ে ঘুমানোর অভ্যাস তৈরি করুন।' },
  18: { week: 18, sizeComparison: 'একটি মিষ্টি আলু', fruitEmoji: '🍠', lengthApprox: '১৪.২ সেমি', weightApprox: '১৯০ গ্রাম', trimester: 2, babyDevelopment: 'ঘুমানো ও জাগার রুটিন তৈরি হচ্ছে।', momBodyChanges: 'রক্তচাপ কিছুটা কমতে পারে, ধীরে দাঁড়াবেন।', tips: 'অ্যানোমালি স্ক্যান করার উপযুক্ত সময় (১৮-২২ সপ্তাহ)।' },
  19: { week: 19, sizeComparison: 'একটি বড় আম', fruitEmoji: '🥭', lengthApprox: '১৫.৩ সেমি', weightApprox: '২৪০ গ্রাম', trimester: 2, babyDevelopment: 'ত্বকে ভারনিক্স নামক সুরক্ষামূলক স্তর তৈরি হচ্ছে।', momBodyChanges: 'পেটের ত্বকে টানটান বা হালকা চুলকানি হতে পারে।', tips: 'পেটে ময়েশ্চারাইজার বা নারিকেল তেল ব্যবহার করুন।' },
  20: { week: 20, sizeComparison: 'একটি পাকা কলা', fruitEmoji: '🍌', lengthApprox: '২৫.৬ সেমি', weightApprox: '৩০০ গ্রাম', trimester: 2, babyDevelopment: 'অর্ধেক পথ সম্পন্ন! শিশু অ্যামনিওটিক ফ্লুইড গিলে প্র্যাকটিস করে।', momBodyChanges: 'বেবি বাম্প এখন স্পষ্টভাবে দৃশ্যমান।', tips: 'অর্ধেক যাত্রা সফলভাবে সম্পন্ন হওয়ায় নিজেকে একটু প্রশান্ত রাখুন!' },
  21: { week: 21, sizeComparison: 'একটি বড় গাজর', fruitEmoji: '🥕', lengthApprox: '২৬.৭ সেমি', weightApprox: '৩৬০ গ্রাম', trimester: 2, babyDevelopment: 'চোখের ভ্রূ ও পাতা স্পষ্টভাবে গঠিত হয়েছে।', momBodyChanges: 'পায়ে পানি আসা বা রাতে টান লাগতে পারে।', tips: 'কলা ও দুধ খান এবং পা একটু উঁচুতে রেখে বিশ্রাম নিন।' },
  22: { week: 22, sizeComparison: 'একটি বড় পেঁপে', fruitEmoji: '🍈', lengthApprox: '২৭.৮ সেমি', weightApprox: '৪৩০ গ্রাম', trimester: 2, babyDevelopment: 'স্পর্শের অনুভূতি তীক্ষ্ণ হচ্ছে—মুখ ও হাত স্পর্শ করে।', momBodyChanges: 'স্ট্রেচ মার্কস দেখা দিতে পারে যা স্বাভাবিক।', tips: 'দিনে ২.৫-৩ লিটার বিশুদ্ধ পানি পান করুন।' },
  23: { week: 23, sizeComparison: 'একটি বড় বেগুন', fruitEmoji: '🍆', lengthApprox: '২৮.৯ সেমি', weightApprox: '৫০০ গ্রাম', trimester: 2, babyDevelopment: 'মানুষের কণ্ঠস্বর পরিষ্কারভাবে চিনতে পারে।', momBodyChanges: 'হাতে বা কব্জিতে হালকা অবশ ভাব হতে পারে।', tips: 'বাবাকে শিশুর সাথে কথা বলতে উৎসাহিত করুন।' },
  24: { week: 24, sizeComparison: 'একটি মিষ্টি ভুট্টা', fruitEmoji: '🌽', lengthApprox: '৩০ সেমি', weightApprox: '৬০০ গ্রাম', trimester: 2, babyDevelopment: 'ফুসফুসে শ্বাস নেওয়ার উপাদান (Surfactant) তৈরি হচ্ছে।', momBodyChanges: 'গর্ভকালীন ডায়াবেটিস পরীক্ষার সময়।', tips: 'ডাক্তারের পরামর্শে OGTT ব্লাড সুগার টেস্ট করান।' },
  25: { week: 25, sizeComparison: 'একটি ফুলকপি', fruitEmoji: '🥦', lengthApprox: '৩৪.৬ সেমি', weightApprox: '৬৬০ গ্রাম', trimester: 2, babyDevelopment: 'ত্বক মসৃণ হচ্ছে ও মাথায় চুল গজাতে শুরু করেছে।', momBodyChanges: 'হালকা বুকজ্বালা বা এসিডিটি হতে পারে।', tips: 'ঝাল-তেল কম খান, খাওয়ার পরপরই শুয়ে পড়বেন না।' },
  26: { week: 26, sizeComparison: 'একটি বড় শসা', fruitEmoji: '🥒', lengthApprox: '৩৫.৬ সেমি', weightApprox: '৭৬০ গ্রাম', trimester: 2, babyDevelopment: 'শিশু এখন চোখ খুলতে ও পলক ফেলতে পারে ও নিয়মিত কিক দেয়!', momBodyChanges: 'রাতে ঘুমে সামান্য অসুবিধা হতে পারে।', tips: 'বাম কাত হয়ে দুই হাঁটুর মাঝে বালিশ রেখে ঘুমান।' },
  27: { week: 27, sizeComparison: 'একটি বড় ফুলকপি', fruitEmoji: '🥬', lengthApprox: '৩৬.৬ সেমি', weightApprox: '৮৭৫ গ্রাম', trimester: 2, babyDevelopment: 'দ্বিতীয় ট্রাইমেস্টার শেষ! মস্তিষ্কের তরঙ্গ পূর্ণাঙ্গ নবজাতকের মতো।', momBodyChanges: 'মাঝেমধ্যে হালকা পেট শক্ত হতে পারে।', tips: 'নিয়মিত ব্যথা মনে হলে ডাক্তারকে জানাবেন।' },
  28: { week: 28, sizeComparison: 'একটি বড় নারকেল', fruitEmoji: '🥥', lengthApprox: '৩৭.৬ সেমি', weightApprox: '১ কেজি', trimester: 3, babyDevelopment: 'তৃতীয় ট্রাইমেস্টার শুরু! শিশুর ওজন ১ কেজি ছুঁয়েছে।', momBodyChanges: 'পিঠের নিচের দিকে ক্লান্তি কিছুটা বাড়তে পারে।', tips: 'প্রতিদিন বেবি কিক কাউন্ট (Kick Count) শুরু করুন।' },
  29: { week: 29, sizeComparison: 'একটি মিষ্টি কুমড়া', fruitEmoji: '🎃', lengthApprox: '৩৮.৬ সেমি', weightApprox: '১.১৫ কেজি', trimester: 3, babyDevelopment: 'পেশি ও ফুসফুস শক্তিশালী হচ্ছে।', momBodyChanges: 'হালকা শ্বাসকষ্ট অনুভূত হতে পারে, সোজা হয়ে বসুন।', tips: 'খাবারে পর্যাপ্ত প্রোটিন, ডিম ও ডাল রাখুন।' },
  30: { week: 30, sizeComparison: 'একটি বড় বাঁধাকপি', fruitEmoji: '🥬', lengthApprox: '৩৯.৯ সেমি', weightApprox: '১.৩ কেজি', trimester: 3, babyDevelopment: 'দৃষ্টিশক্তি উন্নত হচ্ছে ও নিজের হাত-পা ধরে খেলার চেষ্টা করে।', momBodyChanges: 'প্রসব নিয়ে চিন্তা বা মেজাজ ওঠানামা হতে পারে।', tips: 'ইতিবাচক থাকুন ও প্রিয়জনদের সাথে সময় কাটান।' },
  31: { week: 31, sizeComparison: 'একটি রসালো আনারস', fruitEmoji: '🍍', lengthApprox: '৪১.১ সেমি', weightApprox: '১.৫ কেজি', trimester: 3, babyDevelopment: 'তাপমাত্রা নিয়ন্ত্রণ ক্ষমতা তৈরি হচ্ছে, শিশু স্বপ্নও দেখে।', momBodyChanges: 'স্তনে প্রাথমিক কোলোস্ট্রাম তৈরি হতে পারে।', tips: 'হাসপাতালের ব্যাগ গোছানো শুরু করার ভালো সময়।' },
  32: { week: 32, sizeComparison: 'একটি বড় ডালিম / স্কোয়াশ', fruitEmoji: '🍈', lengthApprox: '৪২.৪ সেমি', weightApprox: '১.৭ কেজি', trimester: 3, babyDevelopment: 'হাত-পায়ের নখ গজিয়ে গেছে ও শরীরে চর্বি জমেছে।', momBodyChanges: 'পেটের ওপর হাত রাখলে শিশুর ধাক্কা স্পষ্ট বোঝা যায়।', tips: 'প্রতিদিন ১০টি কিক গুনতে কতক্ষণ লাগে খেয়াল রাখুন।' },
  33: { week: 33, sizeComparison: 'একটি বড় আনারস', fruitEmoji: '🍍', lengthApprox: '৪৩.৭ সেমি', weightApprox: '১.৯ কেজি', trimester: 3, babyDevelopment: 'শিশু মায়ের শরীর থেকে রোগ প্রতিরোধ ক্ষমতা গ্রহণ করছে।', momBodyChanges: 'হাত-পায়ে অতিরিক্ত ফোলা আছে কি না লক্ষ্য করুন।', tips: 'রক্তচাপ নিয়মিত মাপুন।' },
  34: { week: 34, sizeComparison: 'একটি বড় খরমুজা', fruitEmoji: '🍈', lengthApprox: '৪৫ সেমি', weightApprox: '২.১ কেজি', trimester: 3, babyDevelopment: 'ফুসফুস ও স্নায়ুতন্ত্র প্রায় সম্পূর্ণ পরিণত।', momBodyChanges: 'কোমর ও পেলভিক এরিয়ায় চাপ বাড়তে পারে।', tips: 'হসপিটাল ব্যাগে শিশুর পোশাক ও ডকুমেন্টস গুছিয়ে রাখুন।' },
  35: { week: 35, sizeComparison: 'একটি বড় মিষ্টি পেঁপে', fruitEmoji: '🍈', lengthApprox: '৪৬.২ সেমি', weightApprox: '২.৪ কেজি', trimester: 3, babyDevelopment: 'শিশু এখন বেশ শক্ত ধাক্কা ও মোচড় দেয়।', momBodyChanges: 'ঘন ঘন প্রস্রাবের বেগ ও পায়ে ভারী ভাব লাগতে পারে।', tips: 'জরুরি রক্তদাতা ও হাসপাতালে যাওয়ার গাড়ি ঠিক করে রাখুন।' },
  36: { week: 36, sizeComparison: 'একটি পাকা বড় পেঁপে', fruitEmoji: '🍈', lengthApprox: '৪৭.৪ সেমি', weightApprox: '২.৬ কেজি', trimester: 3, babyDevelopment: 'শিশুর মাথা নিচের দিকে নামতে শুরু করতে পারে। ফুসফুস স্বাবলম্বী।', momBodyChanges: 'শ্বাস নেওয়া আগের চেয়ে একটু সহজ মনে হবে।', tips: 'এখন থেকে প্রতি সপ্তাহে ডাক্তারের রুটিন চেকআপ করান।' },
  37: { week: 37, sizeComparison: 'একটি বড় লেটুস / চালকুমড়া', fruitEmoji: '🥬', lengthApprox: '৪৮.৬ সেমি', weightApprox: '২.৯ কেজি', trimester: 3, babyDevelopment: 'পূর্ণমেয়াদি (Early Term)! শিশু জন্ম নেওয়ার জন্য প্রস্তুত।', momBodyChanges: 'প্রসবের প্রাথমিক সংকেতগুলোর প্রতি সতর্ক থাকুন।', tips: 'নিয়মিত ব্যথা বা পানি ভাঙলে দেরি না করে হাসপাতালে যান।' },
  38: { week: 38, sizeComparison: 'একটি তরমুজের ফালি', fruitEmoji: '🍉', lengthApprox: '৪৯.৮ সেমি', weightApprox: '৩.১ কেজি', trimester: 3, babyDevelopment: 'আঁকড়ে ধরার শক্তি মজবুত হয়েছে, চোখ-কান পুরো প্রস্তুত।', momBodyChanges: 'শরীর নিজেকে প্রসবের জন্য প্রস্তুত ও শিথিল করছে।', tips: 'পরিবারের সাহায্য নিন ও সুন্দর দোয়া পড়ুন।' },
  39: { week: 39, sizeComparison: 'একটি মিষ্টি তরমুজ', fruitEmoji: '🍉', lengthApprox: '৫০.৭ সেমি', weightApprox: '৩.৩ কেজি', trimester: 3, babyDevelopment: 'ত্বক মসৃণ ও গোলাপী—শুধু পৃথিবীর আলো দেখার অপেক্ষা!', momBodyChanges: 'জরায়ুর মুখ নরম হতে শুরু করেছে।', tips: 'কিক নিয়মিত হচ্ছে কি না খেয়াল রাখুন ও শান্ত থাকুন।' },
  40: { week: 40, sizeComparison: 'একটি পূর্ণাঙ্গ পাকা তরমুজ', fruitEmoji: '🍉', lengthApprox: '৫১.২ সেমি', weightApprox: '৩.৫ কেজি', trimester: 3, babyDevelopment: 'অভিনন্দন! আপনার প্রসবের কাঙ্ক্ষিত সপ্তাহ এসে গেছে! 🌸👶', momBodyChanges: 'প্রসবের বেদনা যেকোনো মুহূর্তে শুরু হতে পারে।', tips: 'হাসপাতাল ব্যাগের সব কাগজ হাতের কাছে রাখুন। শুভকামনা!' }
};

/**
 * Quick pre-filter: is this message related to Pregnancy / Maternity Tracker?
 */
export const looksPregnancyRelated = (text: string): boolean => {
  if (!text) return false;
  return /(?:প্রেগন্যান্সি|প্রেগনেন্সি|প্রেগনেন্ট|গর্ভবতী|গর্ভাবস্থা|গর্ভধারণ|মাতৃত্ব|সোনামণি|পেটের\s*বাচ্চা|ডেলিভারি\s*(?:ডেট|তারিখ|কবে|হবে)|প্রসব\s*(?:তারিখ|কবে)|বেবি\s*কিক|কিক\s*কাউন্ট|কিক\s*(?:দিয়েছে|দিছে|সেভ|হিসাব|লগ|কয়টি|কত)|ডাক্তার\s*ভিজিট|(?:বাবুর|বাচ্চার|বেবির|babur|baby)\s*(?:কত\s*সপ্তাহ|কয়\s*সপ্তাহ|সপ্তাহ|সাইজ|ওজন|বিকাশ|koto\s*saptah|koto\s*week|\d{1,2}\s*week|size|weight)|pregnan\w*|pragann\w*|pragnan\w*|preagnan\w*|pregnen\w*|pragnency|maternity|gestational|trimester|baby\s*kick|kick\s*count|kicks?\b|due\s*date|\bedd\b|\blmp\b|doctor\s*visit)/i.test(text);
};

export interface ComputedPregnancyStats {
  totalDays: number;
  currentWeek: number;
  currentDayInWeek: number;
  daysRemaining: number;
  trimester: 1 | 2 | 3;
  progressPercent: number;
  lmpDate: Date;
  dueDate: Date;
  milestone: PregnancyWeekMilestone;
}

export const computePregnancyStats = (pregnancy: IPregnancy): ComputedPregnancyStats => {
  const today = getDhakaMidnight();
  let lmpDate: Date;
  if (pregnancy.lmpDate) {
    lmpDate = getDhakaMidnight(new Date(pregnancy.lmpDate));
  } else {
    lmpDate = getDhakaMidnight(new Date(pregnancy.dueDate));
    lmpDate.setUTCDate(lmpDate.getUTCDate() - 280);
  }
  const dueDate = getDhakaMidnight(new Date(pregnancy.dueDate));

  const diffFromLmpMs = today.getTime() - lmpDate.getTime();
  const totalDays = Math.max(0, Math.floor(diffFromLmpMs / (1000 * 60 * 60 * 24)));
  const currentWeek = Math.max(1, Math.min(42, Math.floor(totalDays / 7) + 1));
  const currentDayInWeek = totalDays % 7;

  const diffToDueMs = dueDate.getTime() - today.getTime();
  const daysRemaining = Math.max(0, Math.ceil(diffToDueMs / (1000 * 60 * 60 * 24)));

  let trimester: 1 | 2 | 3 = 1;
  if (currentWeek >= 28) trimester = 3;
  else if (currentWeek >= 14) trimester = 2;

  const progressPercent = Math.min(100, Math.round((totalDays / 280) * 100));
  const weekLookup = Math.min(40, Math.max(1, currentWeek));
  const milestone = PREGNANCY_WEEKS_DATA[weekLookup] || PREGNANCY_WEEKS_DATA[1];

  return {
    totalDays,
    currentWeek,
    currentDayInWeek,
    daysRemaining,
    trimester,
    progressPercent,
    lmpDate,
    dueDate,
    milestone
  };
};

/**
 * Format rich, warm Bengali WhatsApp pregnancy status card
 */
export const formatPregnancyStatusWhatsApp = (
  pregnancy: IPregnancy | null,
  justSetup: boolean = false,
  userHonorific?: string
): string => {
  const salutation = userHonorific ? ` ${userHonorific}` : '';

  if (!pregnancy) {
    return (
      `🤰 *মাতৃত্ব ও প্রেগন্যান্সি কেয়ার ট্র্যাকার*\n\n` +
      `আসসালামু আলাইকুম${salutation}! আপনার এখনো কোনো প্রেগন্যান্সি প্রোফাইল সেভ করা নেই।\n\n` +
      `💡 *শুরু করতে নিচের যেকোনোভাবে লিখুন:*\n` +
      `1️⃣ শেষ পিরিয়ডের তারিখ (LMP) দিয়ে:\n` +
      `   👉 *"আমার শেষ পিরিয়ড ১ অক্টোবর ছিল"*\n` +
      `2️⃣ ডেলিভারির সম্ভাব্য তারিখ (EDD) দিয়ে:\n` +
      `   👉 *"ডেলিভারি ডেট ১০ জুলাই ২০২৭"*\n` +
      `3️⃣ বর্তমান সপ্তাহ জানিয়ে:\n` +
      `   👉 *"আমার প্রেগন্যান্সি ১৬ সপ্তাহ চলছে"*`
    );
  }

  if (pregnancy.status === 'delivered' || pregnancy.status === 'completed') {
    return (
      `🎉 *আলহামদুলিল্লাহ! আপনার মাতৃত্ব যাত্রা সফলভাবে সম্পন্ন হয়েছে!*\n\n` +
      `👶 *সোনামণি:* ${pregnancy.babyNickname || 'সোনামণি'}\n` +
      `নতুন করে ট্র্যাকিং শুরু করতে আপনার নতুন শেষ পিরিয়ডের তারিখ বা ডেলিভারি ডেট লিখুন, অথবা রিসেট করতে লিখুন: *"প্রেগন্যান্সি রিসেট করো"*।`
    );
  }

  const stats = computePregnancyStats(pregnancy);
  const m = stats.milestone;
  const dueBn = formatDateBn(stats.dueDate);
  const trimesterBn = stats.trimester === 1 ? '১ম ট্রাইমেস্টার' : stats.trimester === 2 ? '২য় ট্রাইমেস্টার' : '৩য় ট্রাইমেস্টার';

  const header = justSetup
    ? `🌸 *মাতৃত্ব ও প্রেগন্যান্সি প্রোফাইল সেভ হয়েছে!*`
    : `🤰 *মাতৃত্ব কেয়ার আপডেট (${pregnancy.babyNickname || 'সোনামণি'})*`;

  // Next upcoming visit if any
  const nowMidnight = getDhakaMidnight();
  const upcomingVisit = (pregnancy.doctorVisits || [])
    .filter(v => !v.isCompleted && getDhakaMidnight(new Date(v.date)) >= nowMidnight)
    .sort((a, b) => new Date(a.date).getTime() - new Date(b.date).getTime())[0];

  const visitLine = upcomingVisit
    ? `\n🩺 *পরবর্তী চেকআপ:* ${upcomingVisit.title} (${formatDateBn(new Date(upcomingVisit.date))})`
    : '';

  // Today's kicks count
  const todayKicks = (pregnancy.kickLogs || [])
    .filter(k => getDhakaMidnight(new Date(k.date)).getTime() === nowMidnight.getTime())
    .reduce((sum, k) => sum + (k.count || 0), 0);

  const kickLine = todayKicks > 0
    ? `\n👣 *আজকের বেবি কিক:* ${enToBnDigits(todayKicks)} বার`
    : '';

  return (
    `${header}\n\n` +
    `${m.fruitEmoji} *বর্তমান অবস্থা:* *${enToBnDigits(stats.currentWeek)} সপ্তাহ ${enToBnDigits(stats.currentDayInWeek)} দিন* (${trimesterBn})\n` +
    `📊 *অগ্রগতি:* ${enToBnDigits(stats.progressPercent)}% সম্পন্ন\n` +
    `👶 *বাচ্চার আকার:* ${m.sizeComparison} (${m.lengthApprox}, ~${m.weightApprox})\n` +
    `🗓️ *সম্ভাব্য ডেলিভারি (EDD):* ${dueBn}\n` +
    `⏳ *বাকি আছে:* আর ${enToBnDigits(stats.daysRemaining)} দিন${visitLine}${kickLine}\n\n` +
    `✨ *এই সপ্তাহের বিকাশ:* ${m.babyDevelopment}\n` +
    `💡 *পরামর্শ:* ${m.tips}\n\n` +
    `📝 *দ্রুত কমান্ড:* "আজ ১০টি কিক দিয়েছে" • "ডাক্তার ভিজিট ২৫ ডিসেম্বর" • "বাবুর নাম পুটু"`
  );
};

/**
 * Extract date from natural text specifically allowing future dates (for EDD) or past dates (for LMP)
 */
const extractPregnancyDate = (text: string, allowFuture: boolean): Date | null => {
  const clean = bnToEnDigits(text.toLowerCase());
  const today = getDhakaMidnight();

  // 1. Numeric ISO or DD/MM/YYYY or DD-MM-YYYY
  const isoMatch = clean.match(/(\d{4})[\/\-](\d{1,2})[\/\-](\d{1,2})/);
  if (isoMatch) {
    const d = new Date(Date.UTC(Number(isoMatch[1]), Number(isoMatch[2]) - 1, Number(isoMatch[3])));
    if (!isNaN(d.getTime())) return d;
  }
  const dmyMatch = clean.match(/(\d{1,2})[\/\-](\d{1,2})(?:[\/\-](\d{2,4}))?/);
  if (dmyMatch) {
    const day = Number(dmyMatch[1]);
    const month = Number(dmyMatch[2]) - 1;
    let yr = dmyMatch[3] ? Number(dmyMatch[3]) : today.getUTCFullYear();
    if (yr < 100) yr += 2000;
    if (month >= 0 && month <= 11 && day >= 1 && day <= 31) {
      let cand = new Date(Date.UTC(yr, month, day));
      if (!dmyMatch[3]) {
        if (allowFuture && cand.getTime() < today.getTime() - 24 * 60 * 60 * 1000) {
          cand = new Date(Date.UTC(yr + 1, month, day));
        } else if (!allowFuture && cand.getTime() > today.getTime() + 24 * 60 * 60 * 1000) {
          cand = new Date(Date.UTC(yr - 1, month, day));
        }
      }
      return cand;
    }
  }

  // Month names map with explicit year support
  const monthsMap: Record<string, number> = {
    'জানুয়ারি': 0, 'জানুয়ারি': 0, 'january': 0, 'jan': 0,
    'ফেব্রুয়ারি': 1, 'ফেব্রুয়ারি': 1, 'february': 1, 'feb': 1,
    'মার্চ': 2, 'march': 2, 'mar': 2,
    'এপ্রিল': 3, 'april': 3, 'apr': 3,
    'মে': 4, 'may': 4,
    'জুন': 5, 'june': 5, 'jun': 5,
    'জুলাই': 6, 'july': 6, 'jul': 6,
    'আগস্ট': 7, 'august': 7, 'aug': 7,
    'সেপ্টেম্বর': 8, 'september': 8, 'sep': 8, 'sept': 8,
    'অক্টোবর': 9, 'october': 9, 'oct': 9,
    'নভেম্বর': 10, 'november': 10, 'nov': 10,
    'ডিসেম্বর': 11, 'december': 11, 'dec': 11
  };

  for (const [mName, mIdx] of Object.entries(monthsMap)) {
    const regex = new RegExp(
      `(?:^|[\\s,\\-।/])(\\d{1,2})(?:st|nd|rd|th|শে|ই|এ)?\\s*(?:তারিখ|তারিখে|tarikh|tarik|tarikhe)?\\s*(?:of\\s*)?${mName}(?:\\s*,?\\s*(\\d{4}))?(?:$|[\\s,\\-।/,!?])|(?:^|[\\s,\\-।/])${mName}(?:ের)?\\s*(?:মাসের|মাসে|maser|mase|mas|month)?\\s*(?:এর|এ|er|ar|e|a|of)?\\s*(\\d{1,2})(?:st|nd|rd|th|শে|ই|এ)?(?:\\s*,?\\s*(\\d{4}))?(?:$|[\\s,\\-।/,!?])`,
      'i'
    );
    const match = clean.match(regex);
    if (match) {
      const dayNum = parseInt(match[1] || match[3], 10);
      const explicitYr = match[2] || match[4];
      if (dayNum >= 1 && dayNum <= 31) {
        let yr = explicitYr ? parseInt(explicitYr, 10) : today.getUTCFullYear();
        let cand = new Date(Date.UTC(yr, mIdx, dayNum));
        if (!explicitYr) {
          if (allowFuture && cand.getTime() < today.getTime() - 24 * 60 * 60 * 1000) {
            cand = new Date(Date.UTC(yr + 1, mIdx, dayNum));
          } else if (!allowFuture && cand.getTime() > today.getTime() + 24 * 60 * 60 * 1000) {
            cand = new Date(Date.UTC(yr - 1, mIdx, dayNum));
          }
        }
        return cand;
      }
    }
  }

  // "১৫ তারিখ" / "15 tarikh"
  const tarikhMatch = clean.match(/(\d{1,2})\s*(?:তারিখ|তারিখে|tarikh|tarik|tarikhe)/i);
  if (tarikhMatch) {
    const dayNum = parseInt(tarikhMatch[1], 10);
    if (dayNum >= 1 && dayNum <= 31) {
      let yr = today.getUTCFullYear();
      let mo = today.getUTCMonth();
      let cand = new Date(Date.UTC(yr, mo, dayNum));
      if (allowFuture && cand.getTime() < today.getTime()) {
        mo += 1;
        if (mo > 11) { mo = 0; yr += 1; }
        cand = new Date(Date.UTC(yr, mo, dayNum));
      } else if (!allowFuture && cand.getTime() > today.getTime()) {
        mo -= 1;
        if (mo < 0) { mo = 11; yr -= 1; }
        cand = new Date(Date.UTC(yr, mo, dayNum));
      }
      return cand;
    }
  }

  // Fallback relative phrases (for past LMP or upcoming visits)
  if (!allowFuture && /(?:গতকাল|কালকে|yesterday|gotokal|kalke|আজ|আজকে|aj|ajke|দিন\s*আগে|din\s*age|days?\s*ago)/i.test(clean)) {
    return extractDateFromPeriodMessage(clean);
  }
  if (allowFuture && /(?:আগামীকাল|কাল|কালকে|tomorrow|kalke|agamikal)/i.test(clean)) {
    const d = new Date(today);
    d.setUTCDate(d.getUTCDate() + 1);
    return d;
  }
  if (allowFuture && /(?:পরশু|porshu)/i.test(clean)) {
    const d = new Date(today);
    d.setUTCDate(d.getUTCDate() + 2);
    return d;
  }

  return null;
};

/**
 * Main WhatsApp Handler for Pregnancy / Maternity Care Tracker
 */
export const handleWhatsAppPregnancyCommand = async (
  userId: string | mongoose.Types.ObjectId,
  text: string,
  userHonorific?: string
): Promise<string | null> => {
  if (!looksPregnancyRelated(text)) return null;

  const clean = text.trim();
  const enText = bnToEnDigits(clean);
  const salutation = userHonorific ? ` ${userHonorific}` : '';

  // 1. Delete / Reset / Delivery completion
  if (/(?:ডেলিভারি\s*হয়ে\s*(?:গেছে|ছে)|বাচ্চা\s*হয়ে\s*(?:গেছে|ছে)|delivered|baby\s*born|বাবু\s*হয়েছে)/i.test(clean)) {
    const preg = await Pregnancy.findOne({ userId });
    if (preg) {
      preg.status = 'delivered';
      await preg.save();
    }
    return `🎉 *আলহামদুলিল্লাহ! অনেক অনেক অভিনন্দন${salutation}!* 👶🌸\n\nমা ও নবজাতকের সুস্থতা ও দীর্ঘায়ু কামনা করছি। স্মৃতি লাইফে আপনার মাতৃত্ব যাত্রা সফলভাবে সম্পন্ন হিসেবে সংরক্ষণ করা হয়েছে।`;
  }

  if (/(?:delete|del|remove|reset|ডিলিট|মুছে|রিসেট)/i.test(clean) && !/ভিজিট|visit/i.test(clean)) {
    await Pregnancy.findOneAndDelete({ userId });
    return `🗑️ আপনার মাতৃত্ব ও প্রেগন্যান্সি ট্র্যাকারের তথ্য রিসেট করা হয়েছে${salutation}।`;
  }

  // 2. Weekly reminder toggle
  if (/(?:রিমাইন্ডার|reminder|অ্যালার্ট|alert)/i.test(clean) && /(?:বন্ধ|অফ|off|stop|চালু|অন|on|start)/i.test(clean)) {
    const preg = await Pregnancy.findOne({ userId });
    if (!preg) {
      return `⚠️ প্রথমে আপনার প্রেগন্যান্সি প্রোফাইল সেট করুন। যেমন লিখুন: *"প্রেগন্যান্সি সেটআপ: শেষ পিরিয়ড ১ অক্টোবর"*`;
    }
    const enable = /(?:চালু|অন|on|start|enable)/i.test(clean);
    preg.weeklyReminderEnabled = enable;
    await preg.save();
    return enable
      ? `✅ সাপ্তাহিক প্রেগন্যান্সি আপডেট রিমাইন্ডার চালু করা হয়েছে! প্রতি সপ্তাহে বাবুর বিকাশ সম্পর্কে জানানো হবে। 🌸`
      : `🔕 সাপ্তাহিক প্রেগন্যান্সি আপডেট রিমাইন্ডার বন্ধ করা হয়েছে।`;
  }

  // 3. Baby Nickname change
  const nickMatch = clean.match(/(?:ডাকনাম|নাম|nickname|name)\s*(?:হলো|রাখো|সেট\s*করো|হবে|is|:|=)?\s*[:=\-]?\s*([a-zA-Z\u0980-\u09FF]{2,20})/i);
  if (nickMatch && /(?:বেবি|বাবু|সোনামণি|baby|nickname|ডাকনাম)/i.test(clean) && !/ভিজিট|ডাক্তার|doctor/i.test(clean)) {
    const newNick = nickMatch[1].trim();
    const preg = await Pregnancy.findOne({ userId, status: 'active' });
    if (!preg) {
      return `⚠️ আগে প্রেগন্যান্সি প্রোফাইল সেট করুন (যেমন: *"আমার ১৬ সপ্তাহ চলছে"* বা *"শেষ পিরিয়ড ১ অক্টোবর"*)।`;
    }
    preg.babyNickname = newNick;
    await preg.save();
    return `👶 চমৎকার! আপনার সোনামণির ডাকনাম *"${newNick}"* হিসেবে সেভ করা হয়েছে! 💕`;
  }

  // 4. Baby Kick Logging or Kick History
  const isKickQuery = /(?:কিক\s*(?:হিস্ট্রি|লিস্ট|তালিকা|কয়টি|কতগুলো|কত|দেখাও)|kick\s*(?:history|list|count\s*\?|show)|আজ\s*(?:কয়টি|কত)\s*কিক)/i.test(clean);
  if (isKickQuery && !/(?:দিয়েছে|দিছে|সেভ|লগ|যোগ|add|log|save)/i.test(clean)) {
    const preg = await Pregnancy.findOne({ userId, status: 'active' });
    if (!preg) {
      return formatPregnancyStatusWhatsApp(null, false, userHonorific);
    }
    const logs = preg.kickLogs || [];
    if (logs.length === 0) {
      return `👣 আপনার এখনো কোনো বেবি কিক লগ করা নেই।\n\n💡 কিক সেভ করতে লিখুন:\n👉 *"আজ ১০টি কিক দিয়েছে"* বা *"baby kick 10"*`;
    }
    const recentLines = logs.slice(0, 7).map((l, i) => {
      const d = formatDateBn(new Date(l.date));
      const dur = l.durationMinutes ? ` (${enToBnDigits(l.durationMinutes)} মিনিটে)` : '';
      return `${i + 1}. 👣 *${enToBnDigits(l.count)} বার*${dur} — ${d}`;
    }).join('\n');
    return `👣 *${preg.babyNickname || 'সোনামণি'}-এর সাম্প্রতিক বেবি কিক রেকর্ড:*\n\n${recentLines}`;
  }

  const isKickLog = /(?:কিক|kick|kicks|নড়েছে|নড়ছে|নড়াচড়া)/i.test(clean);
  if (isKickLog) {
    const preg = await Pregnancy.findOne({ userId, status: 'active' });
    if (!preg) {
      return `⚠️ বেবি কিক সেভ করার আগে অনুগ্রহ করে প্রেগন্যান্সি প্রোফাইল সেট করুন।\nযেমন লিখুন: *"আমার ২৮ সপ্তাহ চলছে"* অথবা *"ডেলিভারি ডেট ১৫ মার্চ"*`;
    }

    const countMatch = enText.match(/(\d{1,3})\s*(?:টি|টা|বার|কিক|kicks?|times?)?/i);
    const minsMatch = enText.match(/(\d{1,3})\s*(?:মিনিট|মিনিটে|min|mins|minute|minutes)/i);
    const kickCount = countMatch ? parseInt(countMatch[1], 10) : 1;
    const durationMins = minsMatch ? parseInt(minsMatch[1], 10) : undefined;

    if (kickCount > 0 && kickCount <= 200) {
      preg.kickLogs.unshift({
        date: new Date(),
        count: kickCount,
        durationMinutes: durationMins
      });
      if (preg.kickLogs.length > 60) {
        preg.kickLogs = preg.kickLogs.slice(0, 60);
      }
      await preg.save();

      const durText = durationMins ? ` (${enToBnDigits(durationMins)} মিনিটে)` : '';
      return (
        `👣 *বেবি কিক সেভ হয়েছে!* 👶💕\n\n` +
        `✨ ${preg.babyNickname || 'সোনামণি'} আজ *${enToBnDigits(kickCount)} বার* কিক দিয়েছে${durText}।\n` +
        `💡 নিয়মিত কিক সন্তানের সুস্থতা নির্দেশ করে। সব কিক দেখতে লিখুন: *"কিক হিস্ট্রি দেখাও"*`
      );
    }
  }

  // 5. Doctor Visit Logging or Listing
  const isVisitMsg = /(?:ডাক্তার\s*ভিজিট|ডক্টর\s*ভিজিট|চেকআপ|doctor\s*visit|checkup|অ্যাপয়েন্টমেন্ট|appointment)/i.test(clean);
  if (isVisitMsg) {
    const preg = await Pregnancy.findOne({ userId, status: 'active' });
    if (!preg) {
      return `⚠️ ডাক্তার ভিজিট সেভ করার আগে অনুগ্রহ করে প্রেগন্যান্সি প্রোফাইল সেট করুন (যেমন: *"আমার ১৬ সপ্তাহ চলছে"*)।`;
    }

    const isListVisits = /(?:দেখাও|লিস্ট|কবে|কি\s*কি|কী\s*কী|আছে|list|show|when)/i.test(clean) && !extractPregnancyDate(clean, true);
    if (isListVisits) {
      const visits = (preg.doctorVisits || []).sort((a, b) => new Date(a.date).getTime() - new Date(b.date).getTime());
      if (visits.length === 0) {
        return `🩺 আপনার কোনো ডাক্তার ভিজিট সেভ করা নেই।\n\n💡 যোগ করতে লিখুন:\n👉 *"ডাক্তার ভিজিট ২৫ ডিসেম্বর ডঃ নাসরিন চেকআপ"*`;
      }
      const list = visits.map((v, i) => {
        const icon = v.isCompleted ? '✅' : '🗓️';
        const docStr = v.doctorName ? ` (${v.doctorName})` : '';
        return `${i + 1}. ${icon} *${v.title}*${docStr}\n   📅 ${formatDateBn(new Date(v.date))}`;
      }).join('\n');
      return `🩺 *মাতৃত্বকালীন ডাক্তার ভিজিট তালিকা:*\n\n${list}`;
    }

    const visitDate = extractPregnancyDate(clean, true);
    if (visitDate) {
      const drMatch = clean.match(/(?:ডঃ|ডাঃ|ডাক্তার|dr\.?)\s*([a-zA-Z\u0980-\u09FF.\s]{2,25})/i);
      const doctorName = drMatch ? drMatch[1].trim() : undefined;
      let visitTitle = 'প্রেগন্যান্সি চেকআপ';
      if (/স্ক্যান|scan|আল্ট্রা|ultra/i.test(clean)) visitTitle = 'আল্ট্রাসনোগ্রাম / স্ক্যান';
      else if (/রক্ত|blood|সুগার|ogtt|টেস্ট|test/i.test(clean)) visitTitle = 'ল্যাব টেস্ট ও চেকআপ';
      else if (doctorName) visitTitle = `ডাক্তার ভিজিট (${doctorName})`;

      preg.doctorVisits.push({
        date: visitDate,
        title: visitTitle,
        doctorName,
        isCompleted: false
      });
      preg.doctorVisits.sort((a, b) => new Date(a.date).getTime() - new Date(b.date).getTime());
      await preg.save();

      // Create WhatsApp morning reminder for this visit too
      await Reminder.create({
        userId,
        title: `🩺 মাতৃত্বকালীন চেকআপ: ${visitTitle}`,
        description: `${preg.babyNickname || 'সোনামণি'}-এর জন্য নির্ধারিত ডাক্তার ভিজিট রয়েছে আজ। কাগজপত্র ও প্রেসক্রিপশন সাথে রাখুন।`,
        date: visitDate,
        time: '09:00',
        priority: 'High',
        category: 'health',
        repeat: 'Once',
        status: 'Pending',
        isAlarm: false
      });

      return (
        `🩺 *ডাক্তার ভিজিট সফলভাবে সেভ হয়েছে!* ✅\n\n` +
        `📌 *বিষয়:* ${visitTitle}\n` +
        `📅 *তারিখ:* ${formatDateBn(visitDate)}\n` +
        `🔔 নির্ধারিত তারিখে সকাল ৯টায় আপনাকে রিমাইন্ডার পাঠানো হবে।`
      );
    }
  }

  // 6. Setup / Update via Current Week ("আমার ১৬ সপ্তাহ চলছে", "16 weeks pregnant", "১৬ সপ্তাহের গর্ভবতী")
  const weekMatch = enText.match(/(\d{1,2})\s*(?:সপ্তাহ(?:ের)?|সপ্তাহ|weeks?|wks?|wk)/i);
  const isSetupIntent =
    /(?:সেট|শুরু|সেভ|আপডেট|হিসাব\s*রাখো|হিসাব\s*শুরু|রাখো|ছিল|হবে|চলছে|আছি|আছে|gorbho|গর্ভবতী|গর্ভধারণ|pregnant|setup|start|save|set|track)/i.test(clean) &&
    !/(?:কত\s*সপ্তাহ|কয়\s*সপ্তাহ|কোন\s*সপ্তাহ|স্ট্যাটাস|কেমন\s*আছে|কি\s*অবস্থা|অবস্থা\s*কি|status|update\s*k|koto\s*saptah|koto\s*week|koi\s*week)/i.test(clean);

  if (weekMatch && isSetupIntent) {
    const weeksNum = parseInt(weekMatch[1], 10);
    if (weeksNum >= 1 && weeksNum <= 42) {
      const today = getDhakaMidnight();
      const lmpDate = new Date(today);
      lmpDate.setUTCDate(lmpDate.getUTCDate() - (weeksNum - 1) * 7 - 1);
      const dueDate = new Date(lmpDate);
      dueDate.setUTCDate(dueDate.getUTCDate() + 280);

      const preg = await Pregnancy.findOneAndUpdate(
        { userId },
        {
          userId,
          status: 'active',
          method: 'lmp',
          lmpDate,
          dueDate
        },
        { upsert: true, new: true }
      );
      return formatPregnancyStatusWhatsApp(preg, true, userHonorific);
    }
  }

  // 7. Setup / Update via Due Date (EDD) or Last Period Date (LMP)
  const isDueDateInput = /(?:ডেলিভারি|প্রসব|due\s*date|\bedd\b|বাচ্চা\s*হওয়ার\s*সম্ভাব্য)/i.test(clean);
  const isLmpInput = /(?:শেষ\s*পিরিয়ড|শেষ\s*মাসিক|last\s*period|\blmp\b|কনসিভ|conception|প্রেগন্যান্সি\s*শুরু|গর্ভধারণ)/i.test(clean);

  if (isDueDateInput || isLmpInput) {
    const parsedDate = extractPregnancyDate(clean, isDueDateInput);
    if (parsedDate) {
      let lmpDate: Date;
      let dueDate: Date;
      let method: 'lmp' | 'dueDate' = 'lmp';

      if (isDueDateInput) {
        method = 'dueDate';
        dueDate = parsedDate;
        lmpDate = new Date(dueDate);
        lmpDate.setUTCDate(lmpDate.getUTCDate() - 280);
      } else {
        method = 'lmp';
        lmpDate = parsedDate;
        dueDate = new Date(lmpDate);
        dueDate.setUTCDate(dueDate.getUTCDate() + 280);
      }

      const preg = await Pregnancy.findOneAndUpdate(
        { userId },
        {
          userId,
          status: 'active',
          method,
          lmpDate,
          dueDate
        },
        { upsert: true, new: true }
      );
      return formatPregnancyStatusWhatsApp(preg, true, userHonorific);
    }
  }

  // Also allow setting if user explicitly wrote a date with pregnancy word e.g. "প্রেগন্যান্সি ১ অক্টোবর থেকে"
  const anyDate = extractPregnancyDate(clean, false);
  if (anyDate && isSetupIntent && !/(?:কবে|কত|কোন|\?)/.test(clean)) {
    const lmpDate = anyDate;
    const dueDate = new Date(lmpDate);
    dueDate.setUTCDate(dueDate.getUTCDate() + 280);
    const preg = await Pregnancy.findOneAndUpdate(
      { userId },
      { userId, status: 'active', method: 'lmp', lmpDate, dueDate },
      { upsert: true, new: true }
    );
    return formatPregnancyStatusWhatsApp(preg, true, userHonorific);
  }

  // 8. Default: Return live Pregnancy Status & Weekly Milestone
  const activePreg = await Pregnancy.findOne({ userId });
  return formatPregnancyStatusWhatsApp(activePreg, false, userHonorific);
};
