import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';

function SelfHostRequired() {
  return (
    <div className="min-h-screen flex items-center justify-center bg-background p-4">
      <Card className="w-full max-w-xl">
        <CardHeader>
          <CardTitle className="text-xl">Chưa cấu hình Self-host Backend</CardTitle>
        </CardHeader>
        <CardContent className="space-y-3 text-sm">
          <p className="text-muted-foreground">
            Ứng dụng này chỉ chạy với backend self-host và sẽ không tự động gọi qua Lovable Cloud.
          </p>

          <div className="space-y-2">
            <p className="font-medium">Cách cấu hình (chọn 1):</p>
            <ul className="list-disc pl-5 space-y-1 text-muted-foreground">
              <li>
                Build + chạy frontend trên domain <span className="font-mono">app.&lt;domain&gt;</span> (tự map API sang{' '}
                <span className="font-mono">api.&lt;domain&gt;</span>).
              </li>
              <li>
                Set biến môi trường <span className="font-mono">VITE_API_URL</span> (vd:{' '}
                <span className="font-mono">https://api.domain.com/api</span>).
              </li>
            </ul>
          </div>

          <p className="text-muted-foreground">
            Sau khi cấu hình xong, reload trang.
          </p>
        </CardContent>
      </Card>
    </div>
  );
}

export { SelfHostRequired };
