// Fullscreen triangle premultiplied-alpha composite shader for CEF OSR UI overlay.

struct vs_output
{
    float4 position : SV_POSITION;
    float2 uv : TEXCOORD0;
};

vs_output vs_main(uint vertex_id : SV_VERTEXID)
{
    vs_output output;
    float2 uv = float2((vertex_id << 1) & 2, vertex_id & 2);
    output.uv = uv;
    output.position = float4(uv * float2(2.0f, -2.0f) + float2(-1.0f, 1.0f), 0.0f, 1.0f);
    return output;
}

Texture2D<float4> cef_ui_texture : register(t0);
SamplerState linear_clamp_sampler : register(s0);

float4 ps_main(vs_output input) : SV_TARGET0
{
    // CEF OSR outputs premultiplied BGRA (mapped as RGBA in sRGB/UNORM view depending on pipeline).
    return cef_ui_texture.Sample(linear_clamp_sampler, input.uv);
}
