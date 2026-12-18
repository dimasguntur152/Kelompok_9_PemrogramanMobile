import { authenticatedFetch } from './apiClient';

const readResponse = async (response, fallbackMessage) => {
  let payload = {};
  try {
    payload = await response.json();
  } catch (_error) {
    payload = {};
  }
  if (!response.ok || payload.success === false) {
    throw new Error(payload.error || fallbackMessage);
  }
  return payload;
};

export const saveAdminMenu = async (menu, menuId = null) => {
  const response = await authenticatedFetch(
    menuId ? `/menus/${encodeURIComponent(menuId)}` : '/menus',
    {
      method: menuId ? 'PATCH' : 'POST',
      body: JSON.stringify({
        name: menu.name.trim(),
        category: menu.category.trim(),
        price: Number(menu.price),
        description: menu.description?.trim() || '',
        image: menu.image?.trim() || null,
        label: menu.label?.trim() || null,
        status: menu.status === 'habis' ? 'habis' : 'active',
      }),
    }
  );
  const payload = await readResponse(response, 'Data menu gagal disimpan.');
  return payload;
};

export const deleteAdminMenu = async (menuId) => {
  const response = await authenticatedFetch(`/menus/${encodeURIComponent(menuId)}`, {
    method: 'DELETE',
  });
  return readResponse(response, 'Menu gagal dihapus.');
};