import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useRef,
  useState,
  type ReactNode,
} from 'react';
import { requestsApi } from '../api/requests.api';
import type { DonorSamplePreset, FoodFormDraft, VisionVerdict } from '../types';
import { compressPhoto, validateImageFile } from '../utils/media';
import { useAuth } from './AuthContext';
import { useConfig } from './ConfigContext';

interface DonorDraftContextValue {
  form: FoodFormDraft;
  file: File | null;
  photoUrl: string;
  analysis: VisionVerdict | null;
  editId: number | null;
  updateField: <K extends keyof FoodFormDraft>(field: K, value: FoodFormDraft[K]) => void;
  setCoordinates: (lat: string, lng: string) => void;
  selectPhoto: (rawFile: File | null | undefined) => Promise<File>;
  applyPreset: (preset: DonorSamplePreset) => Promise<{ nextForm: FoodFormDraft; nextFile: File }>;
  loadForEdit: (id: number) => Promise<void>;
  setAnalysis: (verdict: VisionVerdict | null) => void;
  resetDraft: () => void;
}

const DonorDraftContext = createContext<DonorDraftContextValue | null>(null);

function makeInitialForm(lat: string, lng: string, phone: string): FoodFormDraft {
  return {
    title: '',
    description: '',
    weight_kg: '1',
    portions: '',
    expiry_info: '',
    storage_conditions: '',
    contact_phone: phone,
    address: '',
    pickup_time_window: '',
    latitude: lat,
    longitude: lng,
  };
}

export function DonorDraftProvider({ children }: { children: ReactNode }) {
  const { config } = useConfig();
  const { user } = useAuth();
  const defaultLat = config ? config.map_default_center.lat.toFixed(6) : '';
  const defaultLng = config ? config.map_default_center.lng.toFixed(6) : '';
  const defaultPhone = user?.phone ?? '';

  const [form, setForm] = useState<FoodFormDraft>(() =>
    makeInitialForm(defaultLat, defaultLng, defaultPhone),
  );
  const [file, setFile] = useState<File | null>(null);
  const [photoUrl, setPhotoUrl] = useState('');
  const [analysis, setAnalysis] = useState<VisionVerdict | null>(null);
  const [editId, setEditId] = useState<number | null>(null);

  const photoUrlRef = useRef(photoUrl);
  photoUrlRef.current = photoUrl;
  const formRef = useRef(form);
  formRef.current = form;
  const prevUserIdRef = useRef<number | null>(user?.id ?? null);

  useEffect(() => {
    setForm(prev => {
      const nextLat = prev.latitude || defaultLat;
      const nextLng = prev.longitude || defaultLng;
      const nextPhone = prev.contact_phone || (editId ? '' : defaultPhone);
      if (nextLat === prev.latitude && nextLng === prev.longitude && nextPhone === prev.contact_phone) {
        return prev;
      }
      return { ...prev, latitude: nextLat, longitude: nextLng, contact_phone: nextPhone };
    });
  }, [defaultLat, defaultLng, defaultPhone, editId]);

  const resetDraft = useCallback(() => {
    if (photoUrlRef.current) {
      URL.revokeObjectURL(photoUrlRef.current);
    }
    setFile(null);
    setPhotoUrl('');
    setAnalysis(null);
    setEditId(null);
    setForm(makeInitialForm(defaultLat, defaultLng, defaultPhone));
  }, [defaultLat, defaultLng, defaultPhone]);

  useEffect(() => {
    const currentId = user?.id ?? null;
    if (prevUserIdRef.current !== currentId) {
      prevUserIdRef.current = currentId;
      resetDraft();
    }
  }, [user?.id, resetDraft]);

  useEffect(() => {
    return () => {
      if (photoUrlRef.current) {
        URL.revokeObjectURL(photoUrlRef.current);
      }
    };
  }, []);

  const updateField = useCallback(<K extends keyof FoodFormDraft>(field: K, value: FoodFormDraft[K]) => {
    setForm(prev => ({ ...prev, [field]: value }));
    setAnalysis(null);
  }, []);

  const setCoordinates = useCallback((lat: string, lng: string) => {
    setForm(prev => ({ ...prev, latitude: lat, longitude: lng }));
    setAnalysis(null);
  }, []);

  const selectPhoto = useCallback(async (rawFile: File | null | undefined): Promise<File> => {
    const valid = validateImageFile(rawFile);
    const compressed = await compressPhoto(valid);
    if (photoUrlRef.current) {
      URL.revokeObjectURL(photoUrlRef.current);
    }
    const objectUrl = URL.createObjectURL(compressed);
    setFile(compressed);
    setPhotoUrl(objectUrl);
    setAnalysis(null);
    return compressed;
  }, []);

  const applyPreset = useCallback(
    async (preset: DonorSamplePreset): Promise<{ nextForm: FoodFormDraft; nextFile: File }> => {
      const response = await fetch(preset.image_url);
      if (!response.ok) {
        throw new Error('Фото недоступно.');
      }
      const blob = await response.blob();
      const raw = new File([blob], `${preset.key}.jpg`, { type: blob.type || 'image/jpeg' });
      const nextFile = await selectPhoto(raw);

      const prev = formRef.current;
      const nextForm: FoodFormDraft = {
        ...prev,
        title: preset.label,
        description: preset.description,
        weight_kg: preset.weight_kg,
        expiry_info: preset.expiry_info,
        storage_conditions: preset.storage_conditions,
        contact_phone: prev.contact_phone || defaultPhone,
        address: preset.address,
        pickup_time_window: preset.pickup_time_window,
        latitude: prev.latitude || defaultLat,
        longitude: prev.longitude || defaultLng,
      };
      setForm(nextForm);
      return { nextForm, nextFile };
    },
    [selectPhoto, defaultPhone, defaultLat, defaultLng],
  );

  const loadForEdit = useCallback(
    async (id: number): Promise<void> => {
      const f = await requestsApi.getById(id);
      setEditId(f.id);
      setAnalysis(null);
      setForm({
        title: f.title ?? '',
        description: f.description ?? '',
        weight_kg: String(f.weight_kg ?? '1'),
        portions: f.portions !== null && f.portions !== undefined ? String(f.portions) : '',
        expiry_info: f.expiry_info ?? '',
        storage_conditions: f.storage_conditions ?? '',
        contact_phone: f.contact_phone || defaultPhone,
        address: f.address ?? '',
        pickup_time_window: f.pickup_time_window ?? '',
        latitude: String(f.latitude ?? defaultLat),
        longitude: String(f.longitude ?? defaultLng),
      });
      if (f.photo) {
        const res = await fetch(f.photo);
        if (res.ok) {
          const blob = await res.blob();
          const mime = res.headers.get('Content-Type') || blob.type || 'image/jpeg';
          await selectPhoto(new File([blob], 'food.jpg', { type: mime }));
        }
      }
    },
    [defaultPhone, defaultLat, defaultLng, selectPhoto],
  );

  return (
    <DonorDraftContext.Provider
      value={{
        form,
        file,
        photoUrl,
        analysis,
        editId,
        updateField,
        setCoordinates,
        selectPhoto,
        applyPreset,
        loadForEdit,
        setAnalysis,
        resetDraft,
      }}
    >
      {children}
    </DonorDraftContext.Provider>
  );
}

export function useDonorDraft(): DonorDraftContextValue {
  const ctx = useContext(DonorDraftContext);
  if (!ctx) throw new Error('useDonorDraft must be used inside DonorDraftProvider');
  return ctx;
}
