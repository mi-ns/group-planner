/** API calls can receive an HTML access/error page from the hosting gateway. */
export async function readApiResponse<T>(response: Response): Promise<T> {
  const contentType = response.headers.get("content-type") ?? "";
  if (!contentType.includes("application/json") && !contentType.includes("+json")) {
    if (response.redirected || response.status === 401 || response.status === 403) {
      throw new Error("사이트 접속 확인이 필요합니다. 사이트를 새 탭에서 연 뒤 다시 시도해 주세요. 입력한 내용은 이 창에 유지됩니다.");
    }
    throw new Error("서버 응답을 확인하지 못했습니다. 잠시 후 다시 시도해 주세요. 저장 여부는 목표 목록에서 확인할 수 있습니다.");
  }
  try {
    return await response.json() as T;
  } catch {
    throw new Error("서버 응답을 읽지 못했습니다. 잠시 후 다시 시도해 주세요.");
  }
}
