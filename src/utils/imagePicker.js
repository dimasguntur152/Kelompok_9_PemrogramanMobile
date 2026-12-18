import { Alert } from 'react-native';
import * as ImagePicker from 'expo-image-picker';

export const pickImageAssetFromGallery = async (options = {}) => {
  try {
    const permission = await ImagePicker.requestMediaLibraryPermissionsAsync();
    if (!permission.granted) {
      Alert.alert(
        'Izin Galeri Diperlukan',
        'Izinkan akses galeri untuk memilih gambar.'
      );
      return null;
    }

    const allowsEditing = options.allowsEditing ?? true;
    const result = await ImagePicker.launchImageLibraryAsync({
      mediaTypes: ['images'],
      allowsEditing,
      ...(allowsEditing ? { aspect: options.aspect || [1, 1] } : {}),
      quality: options.quality ?? 0.85,
    });

    return result.canceled ? null : result.assets?.[0] ?? null;
  } catch {
    Alert.alert('Galeri Tidak Dapat Dibuka', 'Silakan coba lagi.');
    return null;
  }
};

export const pickImageFromGallery = async (options = {}) => {
  const asset = await pickImageAssetFromGallery(options);
  return asset?.uri ?? null;
};