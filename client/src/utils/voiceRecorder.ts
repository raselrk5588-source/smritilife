export interface MicStreamResult {
  stream: MediaStream | null;
  errorMessage?: string;
  isPermissionBlocked?: boolean;
}

/**
 * Request browser microphone stream directly inside a user gesture with clear diagnostics.
 */
export const requestMicrophoneStream = async (): Promise<MicStreamResult> => {
  if (typeof window === 'undefined') {
    return { stream: null, errorMessage: 'ব্রাউজার পরিবেশ পাওয়া যায়নি।' };
  }

  if (!window.isSecureContext && window.location.hostname !== 'localhost' && window.location.hostname !== '127.0.0.1') {
    return {
      stream: null,
      errorMessage: 'মাইক্রোফোন ব্যবহারের জন্য নিরাপদ HTTPS (https://smritilife.com) সংযোগ প্রয়োজন।'
    };
  }

  if (!navigator.mediaDevices || typeof navigator.mediaDevices.getUserMedia !== 'function') {
    return {
      stream: null,
      errorMessage: 'এই ব্রাউজারে মাইক্রোফোন API সাপোর্ট করছে না। অনুগ্রহ করে Chrome বা Safari দিয়ে ওপেন করুন।'
    };
  }

  try {
    if (navigator.permissions && typeof navigator.permissions.query === 'function') {
      const permStatus = await navigator.permissions.query({ name: 'microphone' as PermissionName });
      if (permStatus.state === 'denied') {
        return {
          stream: null,
          isPermissionBlocked: true,
          errorMessage: 'ব্রাউজারে মাইক্রোফোন ব্লক করা আছে। অ্যাড্রেস বারের বামপাশে 🔒/সেটিংস আইকনে ক্লিক করে Microphone → Allow দিন।'
        };
      }
    }
  } catch {
    // Permissions API is optional (e.g. Safari/Firefox), proceed directly to getUserMedia
  }

  try {
    const stream = await navigator.mediaDevices.getUserMedia({
      audio: {
        echoCancellation: true,
        noiseSuppression: true,
        autoGainControl: true
      }
    });
    return { stream };
  } catch (err: any) {
    const errName = String(err?.name || '');
    if (errName === 'NotAllowedError' || errName === 'PermissionDeniedError' || errName === 'SecurityError') {
      return {
        stream: null,
        isPermissionBlocked: true,
        errorMessage: 'মাইক্রোফোন পারমিশন ব্লক করা আছে। ব্রাউজারের অ্যাড্রেস বারের 🔒 আইকন থেকে Microphone → Allow দিয়ে আবার চেষ্টা করুন।'
      };
    }
    if (errName === 'NotFoundError' || errName === 'DevicesNotFoundError') {
      return {
        stream: null,
        errorMessage: 'আপনার ডিভাইসে কোনো মাইক্রোফোন পাওয়া যায়নি।'
      };
    }
    if (errName === 'NotReadableError' || errName === 'TrackStartError') {
      return {
        stream: null,
        errorMessage: 'অন্য একটি অ্যাপ বা ট্যাব মাইক্রোফোন ব্যবহার করছে। সেটি বন্ধ করে আবার চেষ্টা করুন।'
      };
    }

    // Retry with minimal constraint { audio: true } in case browser rejected advanced audio constraints
    try {
      const fallbackStream = await navigator.mediaDevices.getUserMedia({ audio: true });
      return { stream: fallbackStream };
    } catch (retryErr: any) {
      const retryName = String(retryErr?.name || '');
      if (retryName === 'NotAllowedError' || retryName === 'PermissionDeniedError') {
        return {
          stream: null,
          isPermissionBlocked: true,
          errorMessage: 'মাইক্রোফোন পারমিশন ব্লক করা আছে। ব্রাউজারের 🔒 আইকন থেকে Microphone → Allow দিন।'
        };
      }
      return {
        stream: null,
        errorMessage: 'মাইক্রোফোন চালু করা যায়নি। অনুগ্রহ করে ব্রাউজারের পারমিশন চেক করুন।'
      };
    }
  }
};

/**
 * Create MediaRecorder safely using the first codec supported by the current browser.
 */
export const createSafeMediaRecorder = (
  stream: MediaStream
): { recorder: MediaRecorder; mimeType: string } => {
  if (typeof MediaRecorder === 'undefined') {
    throw new Error('MediaRecorder is not supported in this browser');
  }

  const candidateTypes = [
    'audio/webm;codecs=opus',
    'audio/webm',
    'audio/mp4',
    'audio/ogg;codecs=opus',
    'audio/ogg'
  ];

  const supported =
    typeof MediaRecorder.isTypeSupported === 'function'
      ? candidateTypes.find(t => {
          try {
            return MediaRecorder.isTypeSupported(t);
          } catch {
            return false;
          }
        })
      : undefined;

  if (supported) {
    try {
      const recorder = new MediaRecorder(stream, { mimeType: supported });
      return { recorder, mimeType: recorder.mimeType || supported.split(';')[0] };
    } catch {
      // Fallback to default constructor below
    }
  }

  const recorder = new MediaRecorder(stream);
  return { recorder, mimeType: recorder.mimeType || 'audio/webm' };
};

export const blobToBase64 = (blob: Blob): Promise<string> => {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onerror = () => reject(new Error('Failed to read recorded audio'));
    reader.onloadend = () => {
      const result = String(reader.result || '');
      const idx = result.indexOf(',');
      resolve(idx >= 0 ? result.slice(idx + 1) : result);
    };
    reader.readAsDataURL(blob);
  });
};
